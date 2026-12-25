/**
 * Server-side demo limit, stored only as a keyed hash. A deterrent, not
 * enforcement. Enabled by DEMO_LIMIT_SALT.
 */

import { createHmac } from "crypto";
import type { Request } from "express";

/** How long a hashed visitor record is kept after its demo ends. */
export const DEMO_RETENTION_MS = 24 * 60 * 60 * 1000;

export function isDemoLimitEnabled(): boolean {
  return Boolean(process.env.DEMO_LIMIT_SALT);
}

/**
 * Proxy hop count: only the right end of X-Forwarded-For is trustworthy.
 * Defaults to 1 in production, else 0.
 */
function trustedProxyHops(): number {
  return parseTrustedProxyHops(
    process.env.TRUSTED_PROXY_HOPS,
    process.env.NODE_ENV === "production"
  );
}

/** What a TRUSTED_PROXY_HOPS value means, shared with the startup check. */
export function parseTrustedProxyHops(
  configured: string | undefined,
  production: boolean
): number {
  if (configured) {
    const hops = Number(configured);
    if (Number.isInteger(hops) && hops >= 0) return hops;
  }

  return production ? 1 : 0;
}

/** Count hops from the right; the first entry is caller-supplied. */
export function clientAddress(req: Request): string {
  const direct = req.ip ?? req.socket?.remoteAddress ?? "";
  const hops = trustedProxyHops();
  if (hops === 0) return direct;

  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;

  const chain = (raw ?? "")
    .split(",")
    .map(entry => entry.trim())
    .filter(Boolean);

  if (chain.length === 0) return direct;

  // A short chain falls back to its leftmost entry.
  return chain[Math.max(chain.length - hops, 0)] ?? direct;
}

/** Coarse, to avoid fingerprinting. */
function browserFamily(req: Request): string {
  const ua = String(req.headers["user-agent"] ?? "");

  if (/edg\//i.test(ua)) return "edge";
  if (/chrome|crios/i.test(ua)) return "chrome";
  if (/firefox|fxios/i.test(ua)) return "firefox";
  if (/safari/i.test(ua)) return "safari";
  return "other";
}

/** Null when disabled or without an address. */
export function visitorHash(req: Request): string | null {
  const salt = process.env.DEMO_LIMIT_SALT;
  if (!salt) return null;

  const address = clientAddress(req);
  if (!address) return null;

  return createHmac("sha256", salt)
    .update(`${address}|${browserFamily(req)}`)
    .digest("hex");
}
