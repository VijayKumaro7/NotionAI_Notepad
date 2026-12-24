import { usePageTitle } from "@/hooks/usePageTitle";
import { Link } from "wouter";
import {
  ArrowLeft,
  Cookie,
  Database,
  Monitor,
  Sparkles,
  Download,
  Trash2,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { useServerPresence } from "@/hooks/useServerPresence";

/**
 * What this app stores, where, and who can read it.
 *
 * Written from the code rather than from a template, and deliberately specific:
 * a page that says "we value your privacy" and lists cookie categories nobody
 * set would be worse than nothing, because it cannot be checked. Every claim
 * here names the thing that makes it true — a column, a table, a switch — so a
 * reader can go and look, and so a change that falsifies one of them is
 * something a reviewer can notice.
 *
 * Keep it in step with SECURITY.md, which covers the same ground for people
 * reading the source rather than using the app.
 *
 * Two of the sections describe a server, and this app also ships as a static
 * build with none — so on those deploys they described something that was not
 * there. A privacy page whose specifics are aspirational is the failure this
 * one was written to avoid, so it asks whether the API answers and says which
 * parts do not apply. What the app sets when it has a server stays on the
 * page: that is what a reader checking the source will find.
 */

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Cookie;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
        <Icon className="h-5 w-5 shrink-0 text-primary" />
        {title}
      </h2>
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
        {children}
      </div>
    </section>
  );
}

/** A stored item and what it is for. */
function Item({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-0.5">
      <code className="w-fit rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">
        {name}
      </code>
      <span>{children}</span>
    </li>
  );
}

export default function Privacy() {
  usePageTitle("Privacy");
  const server = useServerPresence();

  return (
    <div
      role="main"
      className="min-h-screen bg-background pb-[var(--cookie-notice-height,0px)]"
    >
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-16">
        <Link
          href="/"
          className="mb-8 inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>

        <div className="mb-8">
          <Logo size="sm" variant="full" />
        </div>

        <h1 className="mb-3 text-3xl font-bold text-foreground">Privacy</h1>
        <p className="mb-10 text-sm leading-relaxed text-muted-foreground">
          The short version: your notes are encrypted in this browser before
          they are stored anywhere, so the server holds a blob it cannot read
          {server.unreachable
            ? " — and on this deployment there is no server at all, so they are never sent anywhere."
            : "."}{" "}
          There is no analytics, no telemetry, and no third-party tracking. What
          follows is the long version, and it is specific on purpose — each
          claim below is something you can check in the source.
        </p>

        <div className="space-y-10">
          <Section icon={Cookie} title="Cookies">
            {server.unreachable && (
              <p className="rounded-md border border-border bg-muted/40 p-3 text-foreground">
                This deployment has no server running, so it sets neither of
                them. Nothing below is stored on your machine under a cookie
                here.
              </p>
            )}
            <p>
              Two, both set by the server, both marked <code>httpOnly</code> so
              no script can read them, and both necessary for the thing you
              asked for:
            </p>
            <ul className="space-y-3">
              <Item name="app_session_id">
                Keeps you signed in. Without it there is no way to be signed in
                at all.
              </Item>
              <Item name="google_oauth_flow">
                Holds the unspent OAuth state and PKCE verifier for the seconds
                a Google sign-in is in flight, and is discarded once it lands.
                Only set if you choose Google.
              </Item>
            </ul>
            <p>
              That is the whole list. Nothing here is for analytics, advertising
              or profiling, which is why the notice at the bottom of the page
              tells you about them rather than asking permission: refusing a
              cookie you need in order to sign in is refusing to sign in, and a
              consent box that cannot honour a No is a box that lies.
            </p>
          </Section>

          <Section icon={Monitor} title="Kept in your browser">
            <p>
              This is a local-first app, so most of what you create never leaves
              the machine you are on unless you sign in and sync it.
            </p>
            <ul className="space-y-3">
              <Item name="IndexedDB">
                Your notes, folders and tags. Note content is encrypted with a
                key held in this browser.
              </Item>
              <Item name="localStorage">
                Small preferences: the light or dark theme, the deadline of a
                running demo session, whether you chose to use the app with no
                server behind it, which sidebar folders you left open, and a
                record that you have seen the cookie notice.
              </Item>
            </ul>
            <p>
              Clearing this site&apos;s data clears all of it. If you have never
              signed in, that is everything the app knows about you.
            </p>
          </Section>

          <Section icon={Database} title="Kept on the server, once you sign in">
            {server.unreachable && (
              <p className="rounded-md border border-border bg-muted/40 p-3 text-foreground">
                None of this applies here. There is no server on this deployment
                and so no account to sign in to, which means nothing in this
                section is stored anywhere.
              </p>
            )}
            <ul className="space-y-3">
              <Item name="Your account">
                The identifier from your sign-in method, and the name and email
                it supplied.
              </Item>
              <Item name="Synced notes">
                Stored as an opaque encrypted blob. The title column is written
                empty and the whole note — title, body and tags — is inside the
                blob, so &ldquo;the server cannot read your notes&rdquo;
                includes their titles.
              </Item>
              <Item name="Published notes">
                A note you publish for real-time collaboration is copied into a
                separate table in readable form, because several people on
                different devices need a server that can order their edits. That
                is a deliberate trade, it applies only to notes you publish, and
                private notes stay encrypted.
              </Item>
              <Item name="Who you shared it with">
                Inviting someone by email grants them a role — editor or viewer
                — recorded against both accounts, so the server knows who may
                open a note you have not published for everyone. A share link
                works differently: anyone holding it gets the role attached to
                that link rather than to an account, so what is stored there is
                the link&apos;s own token and role, not a name. Either kind can
                be revoked on its own.
              </Item>
              <Item name="Chat transcripts">
                Stored in clear text, unlike notes: the server has to rebuild a
                conversation to send it to the model. The chat box has a{" "}
                <span className="text-foreground">Save this chat</span> switch,
                and with it off nothing is written at all. You can delete a
                saved conversation, and it is deleted outright rather than
                flagged.
              </Item>
              <Item name="Two-step verification">
                The shared secret is stored encrypted, so a database dump is not
                a set of working second factors.
              </Item>
              <Item name="Sign-in links">
                A password-reset or email-verification link is single-use, and
                the database holds only a hash of it with an expiry — not the
                token itself, which only exists in the email you were sent.
              </Item>
              <Item name="Where you are signed in">
                Each signed-in session is a row: a coarse label like
                &ldquo;Chrome on macOS&rdquo;, read from the browser and then
                discarded, and a hashed copy of the address it signed in from
                rather than the address itself — enough to answer &ldquo;is this
                still me?&rdquo; without keeping something that could be read
                back out. The account panel lists every one and can end any of
                them; ending one takes effect on its very next request.
              </Item>
              <Item name="Security activity">
                Sign-ins and failures, password and two-step changes, session
                endings and the account&apos;s own deletion are each recorded as
                a type, a hashed address, the same coarse device label, and a
                short fixed reason — never the password that was tried, the link
                from an email, or the cookie itself. A failed sign-in against an
                address nobody registered is recorded without the address:
                writing it down would turn failed guesses into a list of
                addresses this deployment refuses to confirm.
              </Item>
              <Item name="Demo sessions">
                A signed-out visitor&apos;s 30 minutes may be recorded against
                an HMAC of their address and coarse browser family. The address
                itself is never stored, and the record is deleted a day after
                the demo ends.
              </Item>
            </ul>
          </Section>

          <Section icon={Sparkles} title="When you use an AI feature">
            <p>
              The assistant, chat, voice transcription and template drafting all
              call a provider from the server, never from your browser — the
              provider key is not in the page, and the instructions behind each
              action are written on the server rather than sent from it.
            </p>
            <p>
              What reaches the provider is the text you pointed the feature at:
              the note or selection you asked about, the message you typed, or
              the recording you made. Nothing is sent until you press something.
              Notes you never run an AI feature on are never decrypted for it.
            </p>
          </Section>

          <Section
            icon={Database}
            title="Other services, and only if configured"
          >
            <p>
              Each of these is optional, and a deployment that has not set it up
              reports the feature unavailable rather than half-working: Google
              for sign-in, a transactional email service for address
              verification and password resets, reCAPTCHA for the robot check,
              and an S3 bucket for encrypted backups — which are encrypted in
              this browser first, exactly like notes.
            </p>
            <p className="text-foreground">
              There is no analytics provider, no telemetry, no advertising
              network and no third-party tracker anywhere in this app. Nothing
              is sold or shared for marketing.
            </p>
          </Section>

          <Section icon={Download} title="Taking it with you">
            <p>
              Account in the app header has a Download everything button. It
              produces one JSON file holding your notes, your folders and your
              saved chats — the transcripts especially, because they live only
              on the server and there was no other way to get them out.
            </p>
            <p>
              The file lists what it cannot contain as well as what it does:
              your encryption key; notes other people shared with you; the
              readable copies of notes published for collaboration; cloud
              backups, which are already whole copies of the same notes; and
              version history and deleted notes still inside their recovery
              window. Your signed-in devices and your account&apos;s security
              log are not in it either — both are in the account panel, where
              they can be acted on rather than only read. An archive that omits
              something quietly is worse than none, because the gap is only
              found once the original is gone.
            </p>
          </Section>

          <Section icon={Trash2} title="Deleting things">
            <p>
              Notes can be deleted in the app, with a recently-deleted list to
              recover from. Saved chats can be deleted outright. Clearing this
              site&apos;s data removes everything held in this browser.
            </p>
            <p>
              The whole account can go, from Account in the app header. That
              erases the synced notes, anything published for collaboration and
              who it was shared with, the saved chats, the cloud backups, the
              two-step enrolment, every sign-in session and the account&apos;s
              whole security log, and the account row itself — permanently, with
              nothing held back to recover from. It asks for your password, or a
              current code where two-step verification is on, because being
              signed in is not the same as still being you.
            </p>
            <p>
              The copy in this browser is a separate question, and the dialog
              asks rather than assumes: the server&apos;s notes are ciphertext
              it cannot read, while the readable ones are here, and a note that
              was never synced exists nowhere else.
            </p>
            <p>
              Signing in again afterwards starts a new, empty account. The
              identity is not blocked from returning — doing that would mean
              keeping a record of who had left.
            </p>
          </Section>
        </div>

        <p className="mt-12 border-t border-border pt-6 text-xs text-muted-foreground">
          SECURITY.md in the repository covers the same ground for people
          reading the source, including the limitations this page summarises.
        </p>
      </div>
    </div>
  );
}
