import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Cookie } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  acknowledgeCookieNotice,
  shouldShowCookieNotice,
} from "@/lib/cookieNotice";
import { useServerPresence } from "@/hooks/useServerPresence";

/**
 * A notice, not a consent gate (see lib/cookieNotice.ts). Non-modal. With
 * no server there are no cookies, so it warns instead that the browser is
 * the only copy.
 */
export function CookieNotice() {
  // Read once, at mount. Re-reading on every render would let the banner
  // reappear mid-session if another tab cleared storage.
  const [visible, setVisible] = useState(shouldShowCookieNotice);
  const server = useServerPresence();

  const dismiss = useCallback(() => {
    // If the write fails (private mode), the notice simply returns next load.
    acknowledgeCookieNotice();
    setVisible(false);
  }, []);

  const bar = useRef<HTMLDivElement>(null);
  const shown = visible && !server.pending;

  // Publish the fixed bar's height so pages can pad by it
  // (`--cookie-notice-height`).
  useEffect(() => {
    const el = bar.current;
    if (!shown || !el) return;
    const root = document.documentElement;
    const publish = () =>
      root.style.setProperty("--cookie-notice-height", `${el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--cookie-notice-height");
    };
  }, [shown]);

  // The router already waits on this query, so this appears with the page.
  if (!visible || server.pending) return null;

  return (
    <div
      ref={bar}
      role="region"
      aria-label="Cookie notice"
      className="fixed inset-x-0 bottom-0 z-40 p-3 sm:p-4"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-2 rounded-lg border border-border bg-card p-3 sm:p-4 shadow-lg sm:flex-row sm:items-center sm:gap-4">
        <Cookie className="hidden h-5 w-5 shrink-0 text-primary sm:block" />
        <p className="flex-1 text-xs text-muted-foreground sm:text-sm">
          {server.unreachable ? (
            <>
              <span className="font-medium text-foreground">
                No cookies on this deployment.
              </span>{" "}
              Both of this app&apos;s cookies are set by the server, and there
              is none running here, so nothing is stored under a cookie at all.
              No analytics, no telemetry, no third-party tracking either. Your
              notes are encrypted and kept in this browser&apos;s own storage,
              which is the only copy of them.{" "}
            </>
          ) : (
            <>
              <span className="font-medium text-foreground">
                Two cookies, both necessary.
              </span>{" "}
              One keeps you signed in; the other secures a Google sign-in while
              it is in flight. No analytics, no telemetry, no third-party
              tracking — so there is nothing here to opt out of. Your notes are
              encrypted in this browser before they are stored anywhere.{" "}
            </>
          )}
          <Link
            href="/privacy"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            What we store
          </Link>
          .
        </p>
        <Button
          size="sm"
          onClick={dismiss}
          className="btn-premium shrink-0 self-start sm:self-auto"
        >
          Got it
        </Button>
      </div>
    </div>
  );
}
