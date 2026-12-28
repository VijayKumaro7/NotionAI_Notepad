/**
 * Origin check as a second CSRF layer behind SameSite=Lax. No tokens to
 * store.
 */

import type { NextFunction, Request, Response } from "express";
import { ENV } from "./env";

/** Methods that can change state. */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Prefer the configured origin over Host. */
function isTrustedOrigin(origin: string, host: string | undefined): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (ENV.publicOrigin) {
    try {
      return parsed.host === new URL(ENV.publicOrigin).host;
    } catch {
      // A malformed PUBLIC_ORIGIN falls through to the Host comparison rather
      // than refusing every request on the deployment.
    }
  }

  return Boolean(host) && parsed.host === host;
}

/**
 * Uses Origin, falling back to Referer. Neither present means a non-browser
 * client, which has no cookie to abuse.
 */
export function isAllowedRequestOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin) {
    // `null` is an opaque origin and must not pass as absent.
    return isTrustedOrigin(origin, req.headers.host);
  }

  const referer = req.headers.referer;
  if (typeof referer === "string" && referer) {
    try {
      return isTrustedOrigin(new URL(referer).origin, req.headers.host);
    } catch {
      return false;
    }
  }

  return true;
}

export function requireSameOrigin(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (SAFE_METHODS.has(req.method) || isAllowedRequestOrigin(req)) {
    next();
    return;
  }

  // No detail, to avoid revealing the expected origin.
  res.status(403).json({ error: "Cross-origin request refused." });
}
