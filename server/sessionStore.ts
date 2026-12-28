/**
 * Revocable sessions: a signed JWT carries a `sid` checked against its row.
 * Only hashes are stored. 30-day idle and 90-day absolute limits.
 */

import { createHash, createHmac, hkdfSync, randomBytes } from "crypto";
import type { Request } from "express";
import { emitAccessChanged } from "./accessEvents";
import * as db from "./db";

/** How long a signed-in session lasts no matter how much it is used. */
export const SESSION_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000;

/** How long a signed-in session survives without being used. */
export const SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000;

/** Throttles lastSeenAt writes. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export type SessionScope = "full" | "pending_2fa";

/** Why a session stopped. Short, fixed strings — they reach the audit log. */
export type RevocationReason =
  | "signed_out"
  | "password_changed"
  | "password_reset"
  | "revoked_by_user"
  | "revoked_all"
  | "two_factor_disabled"
  | "rotated";

export type SessionCheck =
  | { ok: true; userId: number; scope: SessionScope; sessionId: number }
  | {
      ok: false;
      reason: "unknown" | "revoked" | "expired" | "idle_timeout";
    };

/** 256 bits, base64url. Long enough that guessing is not a strategy. */
export function newSessionId(): string {
  return randomBytes(32).toString("base64url");
}

export const sessionDigest = (sessionId: string) =>
  createHash("sha256").update(sessionId).digest("hex");

/** HMAC of the address; null without a secret. */
export function hashAddress(address: string): string | null {
  const secret = process.env.JWT_SECRET ?? "";
  if (!secret || !address) return null;

  const key = Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(secret, "utf8"),
      Buffer.alloc(0),
      "session-ip",
      32
    )
  );

  return createHmac("sha256", key).update(address).digest("hex");
}

/** A deliberately crude device label; no full user agent is kept. */
export function describeDevice(userAgent: string | undefined): string | null {
  if (!userAgent) return null;

  const ua = userAgent.slice(0, 400);

  const browser = /\bEdg(?:A|iOS)?\//.test(ua)
    ? "Edge"
    : /\bOPR\/|\bOpera\b/.test(ua)
      ? "Opera"
      : /\b(?:Firefox|FxiOS)\//.test(ua)
        ? "Firefox"
        : /\b(?:Chrome|CriOS)\//.test(ua)
          ? "Chrome"
          : /\bSafari\//.test(ua)
            ? "Safari"
            : null;

  const platform = /\biPhone\b|\biPad\b|\biPod\b/.test(ua)
    ? "iOS"
    : /\bAndroid\b/.test(ua)
      ? "Android"
      : /\bMac OS X\b|\bMacintosh\b/.test(ua)
        ? "macOS"
        : /\bWindows\b/.test(ua)
          ? "Windows"
          : /\bCrOS\b/.test(ua)
            ? "ChromeOS"
            : /\bLinux\b/.test(ua)
              ? "Linux"
              : null;

  if (!browser && !platform) return "Unknown browser";
  if (!platform) return browser;
  if (!browser) return platform;

  return `${browser} on ${platform}`;
}

/** How long a session of this scope gets. */
export function lifetimeFor(scope: SessionScope, pendingMs: number): number {
  return scope === "full" ? SESSION_ABSOLUTE_MS : pendingMs;
}

/** The secret is returned once. Null without a database. */
export async function startSession(input: {
  userId: number;
  scope: SessionScope;
  lifetimeMs: number;
  req: Pick<Request, "headers"> & { socket?: unknown };
  address: string;
}): Promise<{ sessionId: string; expiresAt: Date } | null> {
  const sessionId = newSessionId();
  const expiresAt = new Date(Date.now() + input.lifetimeMs);

  const created = await db.createSession({
    userId: input.userId,
    tokenHash: sessionDigest(sessionId),
    scope: input.scope,
    device: describeDevice(
      input.req.headers["user-agent"] as string | undefined
    ),
    ipHash: hashAddress(input.address),
    expiresAt,
  });

  if (!created) return null;

  return { sessionId, expiresAt };
}

/** Check everything before touching lastSeenAt, or expired sessions revive. */
export async function checkSession(
  sessionId: string,
  now = new Date()
): Promise<SessionCheck> {
  const tokenHash = sessionDigest(sessionId);
  const row = await db.findSessionByTokenHash(tokenHash);

  if (!row) return { ok: false, reason: "unknown" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  if (row.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: "expired" };
  }

  // Idle only bounds a full session. A pending one has an absolute deadline of
  // ten minutes, and measuring idleness inside that is measuring nothing.
  if (
    row.scope === "full" &&
    now.getTime() - row.lastSeenAt.getTime() > SESSION_IDLE_MS
  ) {
    await db.revokeSessionByTokenHash(tokenHash, "idle_timeout");
    return { ok: false, reason: "idle_timeout" };
  }

  if (now.getTime() - row.lastSeenAt.getTime() >= TOUCH_INTERVAL_MS) {
    await db.touchSession(tokenHash, now);
  }

  return {
    ok: true,
    userId: row.userId,
    scope: row.scope,
    sessionId: row.id,
  };
}

/** New secret when privileges change; null if the session is gone. */
export async function rotate(input: {
  currentSessionId: string;
  scope: SessionScope;
  lifetimeMs: number;
}): Promise<{ sessionId: string; expiresAt: Date } | null> {
  const sessionId = newSessionId();
  const expiresAt = new Date(Date.now() + input.lifetimeMs);

  const rotated = await db.rotateSession({
    currentTokenHash: sessionDigest(input.currentSessionId),
    nextTokenHash: sessionDigest(sessionId),
    scope: input.scope,
    expiresAt,
  });

  if (!rotated) return null;

  return { sessionId, expiresAt };
}

export async function revoke(
  sessionId: string,
  reason: RevocationReason
): Promise<void> {
  await db.revokeSessionByTokenHash(sessionDigest(sessionId), reason);
  // The row does not say whose it was, so any open connection is re-checked.
  emitAccessChanged({});
}

/** End every session, optionally sparing this one. */
export async function revokeAll(
  userId: number,
  reason: RevocationReason,
  exceptSessionId?: string
): Promise<number> {
  const revoked = await db.revokeAllSessions(
    userId,
    reason,
    exceptSessionId ? sessionDigest(exceptSessionId) : undefined
  );
  emitAccessChanged({ userId });
  return revoked;
}
