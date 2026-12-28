/**
 * Security headers against framing, injected script and referrer leaks.
 * Looser in development for Vite.
 */

import type { NextFunction, Request, Response } from "express";
import { ENV } from "./env";

/** Third parties allowed: reCAPTCHA and Google Fonts. */
const GOOGLE_SCRIPTS = ["https://www.google.com", "https://www.gstatic.com"];
const GOOGLE_FONTS_CSS = "https://fonts.googleapis.com";
const GOOGLE_FONTS_FILES = "https://fonts.gstatic.com";

/** Reduced to an origin so junk cannot widen the policy. */
function chatApiOrigin(): string | null {
  const raw = process.env.CHAT_API_ORIGIN?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

function contentSecurityPolicy(isDevelopment: boolean): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-inline' is not here. Vite emits the production bundle as an
    // external module, so nothing on the page needs it.
    "script-src": ["'self'", ...GOOGLE_SCRIPTS],
    // Libraries set style attributes, which nonces cannot cover.
    "style-src": ["'self'", "'unsafe-inline'", GOOGLE_FONTS_CSS],
    "font-src": ["'self'", GOOGLE_FONTS_FILES, "data:"],
    // data: for the QR code the two-step enrolment draws, blob: for a voice
    // memo played back before it is transcribed.
    "img-src": ["'self'", "data:", "blob:"],
    "media-src": ["'self'", "blob:"],
    "connect-src": ["'self'"],
    // The reCAPTCHA challenge.
    "frame-src": ["'self'", "https://www.google.com"],
    // Nothing may frame us — the anti-clickjacking half of this file.
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    // A form on this page can only post back to this origin, so an injected
    // form cannot ship a password somewhere else.
    "form-action": ["'self'"],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
  };

  const chatOrigin = chatApiOrigin();
  if (chatOrigin) directives["connect-src"].push(chatOrigin);

  if (isDevelopment) {
    // Vite's dev client needs these.
    directives["script-src"].push("'unsafe-inline'", "'unsafe-eval'");
    directives["connect-src"].push("ws:", "wss:");
  } else {
    // Only in production: on a plain-http development server this would make
    // every asset request a broken https one.
    directives["upgrade-insecure-requests"] = [];
  }

  return Object.entries(directives)
    .map(([name, values]) =>
      values.length ? `${name} ${values.join(" ")}` : name
    )
    .join("; ");
}

/** Whether the request reached us over TLS, including through a proxy. */
function isHttps(req: Request): boolean {
  if (req.protocol === "https") return true;

  const forwarded = req.headers["x-forwarded-proto"];
  if (!forwarded) return false;

  const protocols = Array.isArray(forwarded) ? forwarded : forwarded.split(",");
  return protocols.some(proto => proto.trim().toLowerCase() === "https");
}

export function securityHeaders(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const isDevelopment = !ENV.isProduction;

  res.setHeader(
    "Content-Security-Policy",
    contentSecurityPolicy(isDevelopment)
  );
  // Redundant beside frame-ancestors for anything current, and free for
  // anything that is not.
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Cross-origin gets only the origin, so URL tokens do not leak.
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  // The microphone stays available to this origin — voice memos need it. Every
  // other capability is refused outright, including for framed content.
  res.setHeader(
    "Permissions-Policy",
    [
      "accelerometer=()",
      "camera=()",
      "display-capture=()",
      "geolocation=()",
      "gyroscope=()",
      "magnetometer=()",
      "microphone=(self)",
      "payment=()",
      "usb=()",
    ].join(", ")
  );
  // Isolates the window from anything that opens it, so a page that opens the
  // app cannot reach into it through window.opener.
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");

  // HSTS only over TLS, or localhost gets pinned to https.
  if (isHttps(req)) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }

  next();
}

/** no-store on all of /api, so no proxy or back button keeps account data. */
export function noStore(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("Cache-Control", "no-store");
  next();
}

/** Redirect http to https in production, using the forwarded protocol. */
/** Stop `//host` or backslash paths becoming an open redirect. */
export function safePath(originalUrl: string): string {
  const path = originalUrl.replace(/\\/g, "/");
  return `/${path.replace(/^\/+/, "")}`;
}

/**
 * A direct local request with no forwarding headers is not redirected, so
 * production builds can be tested.
 */
function isDirectLoopback(req: Request): boolean {
  const address = req.socket.remoteAddress ?? "";
  const loopback =
    address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1";

  const proxied =
    req.headers["x-forwarded-proto"] !== undefined ||
    req.headers["x-forwarded-for"] !== undefined;

  return loopback && !proxied;
}

export function requireHttps(req: Request, res: Response, next: NextFunction) {
  if (!ENV.isProduction || isHttps(req) || isDirectLoopback(req)) {
    next();
    return;
  }

  // A non-GET request cannot be redirected without losing its body, and
  // replaying it over https is the caller's decision, not ours.
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.status(403).json({ error: "HTTPS is required." });
    return;
  }

  // Built from the configured origin where there is one.
  const origin = ENV.publicOrigin || `https://${req.headers.host ?? ""}`;
  res.redirect(308, new URL(safePath(req.originalUrl), origin).toString());
}
