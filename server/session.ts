/**
 * Every sign-in method ends here, so 2FA, session records and auditing
 * apply to all.
 */

import type { Request, Response } from "express";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { PENDING_SESSION_MS, sdk } from "./_core/sdk";
import * as db from "./db";
import { clientAddress } from "./demoLimit";
import { record } from "./securityLog";
import {
  SESSION_ABSOLUTE_MS,
  revoke,
  rotate,
  sessionDigest,
  startSession,
  type RevocationReason,
} from "./sessionStore";

export type SignedInUser = {
  id: number;
  openId: string;
  name: string | null;
};

/** Refuse rather than issue an unrevocable cookie. */
export class SessionUnavailableError extends Error {
  constructor() {
    super("Sessions are unavailable on this server right now.");
    this.name = "SessionUnavailableError";
  }
}

/** Returns the destination instead of redirecting. */
export async function establishSession(
  req: Request,
  res: Response,
  user: SignedInUser
): Promise<{ needsSecondFactor: boolean; destination: string }> {
  const twoFactor = await db.getTwoFactor(user.id);
  const needsSecondFactor = Boolean(twoFactor?.confirmedAt);

  const expiresInMs = needsSecondFactor
    ? PENDING_SESSION_MS
    : SESSION_ABSOLUTE_MS;

  const started = await startSession({
    userId: user.id,
    scope: needsSecondFactor ? "pending_2fa" : "full",
    lifetimeMs: expiresInMs,
    req,
    address: clientAddress(req),
  });

  if (!started) throw new SessionUnavailableError();

  const sessionToken = await sdk.createSessionToken(user.openId, {
    name: user.name || "",
    expiresInMs,
    scope: needsSecondFactor ? "pending_2fa" : "full",
    sid: started.sessionId,
  });

  res.cookie(COOKIE_NAME, sessionToken, {
    ...getSessionCookieOptions(req),
    maxAge: expiresInMs,
  });

  await record(req, {
    userId: user.id,
    // A sign-in that still owes a code is not a sign-in yet, and logging it as
    // one would make the log say someone got in when they did not.
    type: needsSecondFactor ? "sign_in_first_factor" : "sign_in_succeeded",
  });

  // Anyone still owing a code goes to /login, which reads the pending cookie
  // and asks for it. Everyone else lands in the workspace.
  return {
    needsSecondFactor,
    destination: needsSecondFactor ? "/login" : "/app",
  };
}

/** Rotate on promotion, against session fixation. */
export async function completeSecondFactor(
  req: Request,
  res: Response,
  input: { sid: string; openId: string; name: string }
): Promise<void> {
  const rotated = await rotate({
    currentSessionId: input.sid,
    scope: "full",
    lifetimeMs: SESSION_ABSOLUTE_MS,
  });

  if (!rotated) throw new SessionUnavailableError();

  const token = await sdk.createSessionToken(input.openId, {
    name: input.name,
    expiresInMs: SESSION_ABSOLUTE_MS,
    scope: "full",
    sid: rotated.sessionId,
  });

  res.cookie(COOKIE_NAME, token, {
    ...getSessionCookieOptions(req),
    maxAge: SESSION_ABSOLUTE_MS,
  });
}

/** Rotate after a password change; does nothing without a live session. */
export async function rotateCurrentSession(
  req: Request,
  res: Response,
  input: { sid: string; openId: string; name: string | null }
): Promise<void> {
  const rotated = await rotate({
    currentSessionId: input.sid,
    scope: "full",
    lifetimeMs: SESSION_ABSOLUTE_MS,
  });

  if (!rotated) return;

  const token = await sdk.createSessionToken(input.openId, {
    name: input.name || "",
    expiresInMs: SESSION_ABSOLUTE_MS,
    scope: "full",
    sid: rotated.sessionId,
  });

  res.cookie(COOKIE_NAME, token, {
    ...getSessionCookieOptions(req),
    maxAge: SESSION_ABSOLUTE_MS,
  });
}

/** Revoke, then clear the cookie. */
export async function endSession(
  req: Request,
  res: Response,
  reason: RevocationReason = "signed_out"
): Promise<{ userId: number | null }> {
  const session = await sdk.verifySession(sdk.readSessionCookie(req));

  if (session?.sid) {
    await revoke(session.sid, reason);
  }

  res.clearCookie(COOKIE_NAME, {
    ...getSessionCookieOptions(req),
    maxAge: -1,
  });

  if (!session) return { userId: null };

  const user = await db.getUserByOpenId(session.openId);
  return { userId: user?.id ?? null };
}

/** The sid on this request, if it carries a session cookie we minted. */
export async function currentSessionId(req: Request): Promise<string | null> {
  const session = await sdk.verifySession(sdk.readSessionCookie(req));
  return session?.sid ?? null;
}

/** The row id, safe to send to the browser. */
export async function currentSessionRowId(
  req: Request
): Promise<number | null> {
  const sid = await currentSessionId(req);
  if (!sid) return null;

  const row = await db.findSessionByTokenHash(sessionDigest(sid));
  return row?.id ?? null;
}
