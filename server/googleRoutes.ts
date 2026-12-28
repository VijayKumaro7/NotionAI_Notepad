/** Express, because Google's redirect needs a 302 with a cookie. */

import type { Express, Request, Response } from "express";
import { parseCookie as parseCookieHeader } from "cookie";
import { getSessionCookieOptions } from "./_core/cookies";
import * as db from "./db";
import {
  GoogleAuthError,
  authorizeUrl,
  createFlowSecrets,
  exchangeCode,
  isGoogleConfigured,
  openFlow,
  resolveGoogleAccount,
  sameSecret,
  FLOW_TTL_MS,
  flowSecret,
  sealFlow,
} from "./googleAuth";
import { establishSession } from "./session";
import { clientAddress } from "./demoLimit";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

const FLOW_COOKIE = "google_oauth_flow";

/** No cookie-parser; parse as sdk.ts does. */
function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  return parseCookieHeader(header)[name];
}

const getQueryParam = (req: Request, key: string): string | undefined => {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
};

/** Errors go back to /login as a code, never as a message in the URL. */
const failSignIn = (res: Response, reason: string) =>
  res.redirect(302, `/login?error=${encodeURIComponent(reason)}`);

/**
 * One shared limit for both routes. express-rate-limit so analysis sees it;
 * keyed with clientAddress through ipKeyGenerator so IPv6 /64s share a
 * bucket.
 */
const googleAuthRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req: Request) => ipKeyGenerator(clientAddress(req)),
  // draft-7 RateLimit headers.
  standardHeaders: "draft-7",
  legacyHeaders: false,
  // Silence the trust-proxy warning; we use our own keyGenerator.
  validate: { xForwardedForHeader: false },
  // Redirect to /login rather than a bare 429, clearing the flow cookie.
  handler: (req: Request, res: Response) => {
    res.clearCookie(FLOW_COOKIE, getSessionCookieOptions(req));
    failSignIn(res, "rate_limited");
  },
});

export function registerGoogleRoutes(app: Express) {
  app.get(
    "/api/auth/google/start",
    googleAuthRateLimit,
    async (req: Request, res: Response) => {
      if (!isGoogleConfigured()) {
        failSignIn(res, "google_unavailable");
        return;
      }

      try {
        const secrets = createFlowSecrets();
        const sealed = await sealFlow(secrets, flowSecret());
        const cookieOptions = getSessionCookieOptions(req);

        res.cookie(FLOW_COOKIE, sealed, {
          ...cookieOptions,
          // Explicit although spread above, so it cannot be dropped and CodeQL
          // can see it.
          httpOnly: true,
          // Explicit for readers and CodeQL. Not literal `true`, which breaks
          // plain-http development.
          secure: cookieOptions.secure,
          // Lax: Strict is not sent on the redirect back from Google.
          sameSite: "lax",
          maxAge: FLOW_TTL_MS,
        });

        res.redirect(302, authorizeUrl(secrets));
      } catch (error) {
        console.error("[Google] Could not start sign-in", error);
        failSignIn(res, "google_unavailable");
      }
    }
  );

  app.get(
    "/api/auth/google/callback",
    googleAuthRateLimit,
    async (req: Request, res: Response) => {
      const code = getQueryParam(req, "code");
      const state = getQueryParam(req, "state");

      // Google reports a refusal here — a closed consent screen, mostly.
      const googleError = getQueryParam(req, "error");
      if (googleError) {
        res.clearCookie(FLOW_COOKIE, getSessionCookieOptions(req));
        failSignIn(res, "google_declined");
        return;
      }

      if (!code || !state) {
        failSignIn(res, "missing_code");
        return;
      }

      try {
        const secrets = await openFlow(
          readCookie(req, FLOW_COOKIE),
          flowSecret()
        );

        // State ties the callback to the browser that started it.
        if (!sameSecret(state, secrets.state)) {
          throw new GoogleAuthError("State did not match.", "bad_state");
        }

        // One flow, one use — cleared before anything else can go wrong, so a
        // replayed callback finds nothing to compare against.
        res.clearCookie(FLOW_COOKIE, getSessionCookieOptions(req));

        const identity = await exchangeCode({
          code,
          codeVerifier: secrets.codeVerifier,
          nonce: secrets.nonce,
        });

        const user = await resolveGoogleAccount(identity, db);
        const { destination } = await establishSession(req, res, user);
        res.redirect(302, destination);
      } catch (error) {
        res.clearCookie(FLOW_COOKIE, getSessionCookieOptions(req));

        if (error instanceof GoogleAuthError) {
          console.warn(
            "[Google] Sign-in refused:",
            error.reason,
            error.message
          );
          failSignIn(res, error.reason);
          return;
        }

        console.error("[Google] Callback failed", error);
        failSignIn(res, "callback_failed");
      }
    }
  );
}
