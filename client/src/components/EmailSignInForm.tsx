import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { MIN_PASSWORD_LENGTH } from "@shared/password";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Mail, Lock, ArrowLeft } from "lucide-react";
import { Recaptcha, type RecaptchaHandle } from "@/components/Recaptcha";

export type Mode = "signin" | "register" | "forgot";

/**
 * Email and password, plus Google.
 *
 * Only the methods the server says it can actually do are offered — a Google
 * button that dead-ends because no client id is configured is worse than no
 * button. The success messages are deliberately identical whether or not an
 * address has an account; the server is careful about that and the UI must not
 * undo it by saying something more specific.
 */
export function EmailSignInForm({
  initialMode = "signin",
}: {
  /** "forgot" opens on the reset form, for the link in the password-changed email. */
  initialMode?: Mode;
} = {}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const recaptcha = useRef<RecaptchaHandle | null>(null);
  /**
   * Which mode `notice` belongs to, so a reply that lands after the person has
   * switched forms does not write a message into one that never asked the
   * question. `register` and `forgot` both set this when they fire and both
   * check it before setting `notice`; the mode-switch buttons clear it, the
   * same identity check `ShareModal`'s `openNoteId` and `AIChatBox`'s
   * `inFlight.owns` already use for a reply that outlives what it was for.
   */
  const noticeFor = useRef<Mode | null>(null);

  // A token is spent once Google has verified it, so every outcome — success or
  // failure — has to clear the tick. Leaving it would make the next submit send
  // a token the server has already seen and will refuse.
  const clearRecaptcha = () => recaptcha.current?.reset();

  const methods = trpc.auth.methods.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });

  const signIn = trpc.auth.email.signIn.useMutation({
    onSettled: clearRecaptcha,
    onSuccess: ({ destination }) => {
      // A full load rather than a client-side navigation: the session cookie
      // was just set, and every query mounted under the old signed-out state
      // has to be re-made against the new one.
      window.location.href = destination;
    },
    onError: error => toast.error(error.message),
  });

  const register = trpc.auth.email.register.useMutation({
    onSettled: clearRecaptcha,
    onSuccess: ({ message }) => {
      if (noticeFor.current !== "register") return;
      setNotice(message);
      setPassword("");
    },
    onError: error => toast.error(error.message),
  });

  const forgot = trpc.auth.email.requestPasswordReset.useMutation({
    onSettled: clearRecaptcha,
    onSuccess: ({ message }) => {
      if (noticeFor.current !== "forgot") return;
      setNotice(message);
    },
    onError: error => toast.error(error.message),
  });

  const busy = signIn.isPending || register.isPending || forgot.isPending;
  const emailReady = methods.data?.email ?? false;
  const googleReady = methods.data?.google ?? false;
  const recaptchaSiteKey = methods.data?.recaptchaSiteKey ?? null;
  const recaptchaNeeded = Boolean(recaptchaSiteKey);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setNotice(null);

    // Empty when the box is unticked. Sent anyway rather than blocked here: the
    // server decides, and it is the only side that can. A client-side "tick the
    // box first" is a convenience, not a check.
    const recaptchaToken = recaptcha.current?.getToken() ?? "";

    if (recaptchaNeeded && !recaptchaToken) {
      toast.error("Confirm you are not a robot first");
      return;
    }

    if (mode === "forgot") {
      noticeFor.current = "forgot";
      forgot.mutate({ email, recaptchaToken });
      return;
    }
    if (mode === "register") {
      noticeFor.current = "register";
      register.mutate({
        email,
        password,
        name: name.trim() || undefined,
        recaptchaToken,
      });
      return;
    }
    signIn.mutate({ email, password, recaptchaToken });
  };

  if (methods.isLoading) {
    return (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
  }

  // "The server says these are off" and "no server answered" are different
  // problems with different fixes, and they must not render the same sentence:
  // "not configured on this server" sends someone off to set environment
  // variables that will change nothing.
  //
  // The whole-API-is-gone case belongs to the page rather than to this form —
  // the portal button lives out there too, and NoServerNotice is where the
  // static-only deploy is explained and offered a way in. What is left here is
  // the narrow case where only this one query failed, which is worth saying
  // because the alternative is a form with no fields and no explanation.
  if (methods.isError) {
    return (
      <p className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
        Could not reach the server to see which sign-in methods it offers.
        Reload to try again.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {googleReady && (
        <>
          {/* A plain link, not a fetch: the server answers with a redirect to
              Google and sets the flow cookie on the way. */}
          <Button asChild size="lg" variant="outline" className="w-full">
            <a href="/api/auth/google/start">Continue with Google</a>
          </Button>

          {emailReady && (
            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground">or</span>
              <span className="h-px flex-1 bg-border" />
            </div>
          )}
        </>
      )}

      {emailReady && (
        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && (
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Your name (optional)"
              autoComplete="name"
              disabled={busy}
            />
          )}

          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              disabled={busy}
              className="pl-10"
            />
          </div>

          {mode !== "forgot" && (
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                type="password"
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder={
                  mode === "register"
                    ? `At least ${MIN_PASSWORD_LENGTH} characters`
                    : "Password"
                }
                // The browser is told which of the two this is, so a password
                // manager offers to save a new one rather than overwrite.
                autoComplete={
                  mode === "register" ? "new-password" : "current-password"
                }
                disabled={busy}
                className="pl-10"
              />
            </div>
          )}

          {recaptchaSiteKey && (
            <Recaptcha
              ref={recaptcha}
              siteKey={recaptchaSiteKey}
              onError={message => toast.error(message)}
            />
          )}

          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy && <Spinner className="mr-2" />}
            {mode === "signin" && "Sign in"}
            {mode === "register" && "Create account"}
            {mode === "forgot" && "Send a reset link"}
          </Button>
        </form>
      )}

      {notice && (
        <p className="text-sm text-center text-muted-foreground bg-muted/40 rounded-lg p-3">
          {notice}
        </p>
      )}

      {emailReady && (
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm">
          {mode !== "signin" ? (
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setNotice(null);
                noticeFor.current = null;
              }}
              className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to sign in
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setNotice(null);
                  noticeFor.current = null;
                }}
                className="text-primary hover:underline"
              >
                Create an account
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("forgot");
                  setNotice(null);
                  noticeFor.current = null;
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                Forgot password?
              </button>
            </>
          )}
        </div>
      )}

      {!emailReady && !googleReady && (
        <p className="text-sm text-center text-muted-foreground">
          The server is running but has no email or Google sign-in configured
          yet.
        </p>
      )}

      {/* Separates these methods from the portal button the page puts below.
          Here because only this form knows whether there is anything above. */}
      {(emailReady || googleReady) && (
        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs text-muted-foreground">or</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      )}
    </div>
  );
}
