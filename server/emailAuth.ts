/**
 * Email and password sign-in. Never reveal whether an account exists
 * (wording or timing); unverified addresses cannot sign in; tokens are
 * single-use and hashed; sessions go through the 2FA gate.
 */

import { createHash, randomBytes, randomUUID } from "crypto";
import { waitMinutes } from "./_core/retryText";
import * as db from "./db";
import { appUrl, isEmailConfigured, sendEmail } from "./email";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  hashPassword,
  needsRehash,
  verifyPassword,
} from "./password";
import {
  changeAttemptLimiter,
  resetRequestLimiter,
  registerLimiter,
  signInByEmailLimiter,
  signInByOriginLimiter,
  signInLimiter,
} from "./rateLimit";
import { recordForUser } from "./securityLog";
import { revokeAll } from "./sessionStore";

export class EmailAuthError extends Error {
  constructor(
    message: string,
    readonly reason:
      | "invalid_credentials"
      | "unverified"
      | "rate_limited"
      | "invalid_token"
      | "weak_password"
      | "unavailable",
    /** For the audit log only. */
    readonly userId?: number
  ) {
    super(message);
    this.name = "EmailAuthError";
  }
}

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

/** One message for every failure. */
const SIGN_IN_FAILED = "That email or password is not right.";

/** Hashed against when no account exists, to equalise timing. */
let decoyHash: string | null = null;
async function getDecoyHash(): Promise<string> {
  if (!decoyHash)
    decoyHash = await hashPassword(randomBytes(32).toString("hex"));
  return decoyHash;
}

const tokenDigest = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** 256 bits from the CSPRNG. Long enough that guessing is not a strategy. */
const newToken = () => randomBytes(32).toString("base64url");

export function assertPasswordAcceptable(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new EmailAuthError(
      `Use at least ${MIN_PASSWORD_LENGTH} characters — length matters more than symbols.`,
      "weak_password"
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new EmailAuthError(
      `Keep it under ${MAX_PASSWORD_LENGTH} characters.`,
      "weak_password"
    );
  }
}

async function limit(
  limiter: {
    check: (
      key: string
    ) => Promise<{ allowed: boolean; retryAfterMs?: number }>;
  },
  key: string
): Promise<void> {
  const result = await limiter.check(key);
  if (result.allowed) return;

  throw new EmailAuthError(
    `Too many attempts. Try again in ${waitMinutes(result.retryAfterMs ?? 60000)}.`,
    "rate_limited"
  );
}

/** Always answers the same; a taken address is told by email. */
export async function register(input: {
  email: string;
  password: string;
  name?: string;
  origin: string;
}): Promise<void> {
  assertPasswordAcceptable(input.password);
  await limit(registerLimiter, `register:${input.origin}`);

  if (!isEmailConfigured()) {
    throw new EmailAuthError(
      "Email sign-up is not available on this server yet.",
      "unavailable"
    );
  }

  const email = db.normalizeEmail(input.email);

  // Hash before branching so both paths take the same time.
  const passwordHash = await hashPassword(input.password);

  const existing = await db.getUserByEmail(email);

  if (existing) {
    // Someone tried to take an address that is already in use. Tell the owner,
    // not the person at the keyboard.
    await sendEmail({
      to: email,
      subject: "Someone tried to sign up with your email",
      text: [
        "Somebody tried to create an account with this address.",
        "",
        "You already have one, so nothing has changed and no new account was made.",
        "If that was you, sign in instead — and use 'Forgot password' if you need to.",
        "",
        appUrl("/login"),
      ].join("\n"),
    }).catch(() => undefined);
    return;
  }

  const created = await db.insertUser({
    // Namespaced so the origin of an identity is legible, and random rather
    // than derived from the address so the identifier does not leak it.
    openId: `email:${randomUUID()}`,
    email,
    name: input.name?.trim() || null,
    passwordHash,
    loginMethod: "email",
    lastSignedIn: new Date(),
  });

  // Lost the race against a simultaneous registration for the same address.
  // The unique index decided; say nothing different.
  if (!created) return;

  await issueVerificationEmail(created.id, email);
}

async function issueVerificationEmail(
  userId: number,
  email: string
): Promise<void> {
  const token = newToken();
  await db.createEmailAuthToken({
    userId,
    purpose: "verify_email",
    tokenHash: tokenDigest(token),
    expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
  });

  await sendEmail({
    to: email,
    subject: "Confirm your email",
    text: [
      "Confirm this address to finish setting up your notes account:",
      "",
      appUrl(`/verify-email?token=${encodeURIComponent(token)}`),
      "",
      "The link works once and expires in 24 hours.",
      "If you did not sign up, ignore this — no account can be used until it is confirmed.",
    ].join("\n"),
  });
}

/** Spend a verification link. Returns the user id it belonged to. */
export async function verifyEmail(token: string): Promise<number> {
  const record = await db.consumeEmailAuthToken(
    tokenDigest(token),
    "verify_email"
  );
  if (!record) {
    throw new EmailAuthError(
      "That confirmation link is invalid or has already been used.",
      "invalid_token"
    );
  }

  await db.markEmailVerified(record.userId);
  return record.userId;
}

/** Session minting is the caller's job. */
export async function signIn(input: {
  email: string;
  password: string;
  origin: string;
}): Promise<{ id: number; openId: string; name: string | null }> {
  await limit(signInByOriginLimiter, `signin-origin:${input.origin}`);

  const email = db.normalizeEmail(input.email);
  // The attempts that lock an account are the ones from the same address, so
  // knowing someone's email is not enough to lock them out of their own.
  await limit(signInByEmailLimiter, `signin-email:${email}`);
  await limit(signInLimiter, `signin:${email}|${input.origin}`);

  const user = await db.getUserByEmail(email);

  // No account, or an account with no password — a Google-only or portal user.
  // Both still pay for a hash, so the response time says nothing.
  const storedHash = user?.passwordHash ?? (await getDecoyHash());
  const ok = await verifyPassword(input.password, storedHash);

  if (!ok || !user || !user.passwordHash) {
    throw new EmailAuthError(SIGN_IN_FAILED, "invalid_credentials", user?.id);
  }

  if (!user.emailVerifiedAt) {
    // Only reachable by someone who knows the password.
    throw new EmailAuthError(
      "Confirm your email address first — check your inbox for the link.",
      "unverified",
      user.id
    );
  }

  // The password was right, so the plaintext is in hand: the one moment a
  // stored hash made with weaker parameters can be upgraded.
  if (needsRehash(user.passwordHash)) {
    await db.setPasswordHash(user.id, await hashPassword(input.password));
  }

  await signInLimiter.reset(`signin:${email}|${input.origin}`);
  await signInByEmailLimiter.reset(`signin-email:${email}`);
  await db.touchLastSignedIn(user.id);

  return { id: user.id, openId: user.openId, name: user.name };
}

/** Same response whether or not the account exists. */
export async function requestPasswordReset(input: {
  email: string;
}): Promise<void> {
  const email = db.normalizeEmail(input.email);
  await limit(resetRequestLimiter, `reset:${email}`);

  if (!isEmailConfigured()) return;

  const user = await db.getUserByEmail(email);
  if (!user?.passwordHash) return;

  // The account-scoped half of the event. The procedure records the attempt
  // with no user id; this branch is the only place that knows there is one.
  await recordForUser({
    userId: user.id,
    type: "password_reset_requested",
  });

  const token = newToken();
  await db.createEmailAuthToken({
    userId: user.id,
    purpose: "reset_password",
    tokenHash: tokenDigest(token),
    expiresAt: new Date(Date.now() + RESET_TTL_MS),
  });

  // Not awaited, so timing does not reveal the account. Failures are logged.
  void sendEmail({
    to: email,
    subject: "Reset your password",
    text: [
      "Use this link to set a new password:",
      "",
      appUrl(`/reset-password?token=${encodeURIComponent(token)}`),
      "",
      "The link works once and expires in an hour.",
      "If you did not ask for this, ignore it — your password has not changed.",
    ].join("\n"),
  }).catch(error => {
    console.error("[EmailAuth] Reset email failed to send", error);
  });
}

/** Spend a reset link and set the new password. */
export async function resetPassword(input: {
  token: string;
  password: string;
}): Promise<void> {
  assertPasswordAcceptable(input.password);

  const record = await db.consumeEmailAuthToken(
    tokenDigest(input.token),
    "reset_password"
  );
  if (!record) {
    throw new EmailAuthError(
      "That reset link is invalid or has already been used.",
      "invalid_token"
    );
  }

  await db.setPasswordHash(record.userId, await hashPassword(input.password));

  // Any other reset link already sitting in an inbox stops working now.
  await db.invalidateEmailAuthTokens(record.userId, "reset_password");

  // A reset revokes every session, including the requester's.
  await revokeAll(record.userId, "password_reset");

  // Completing a reset also verifies the address.
  await db.markEmailVerified(record.userId);

  await recordForUser({
    userId: record.userId,
    type: "password_reset_completed",
  });
}

/**
 * Requires the current password, so a stolen session cannot change it. The
 * caller handles sessions.
 */
export async function changePassword(input: {
  user: { id: number; passwordHash: string | null };
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  assertPasswordAcceptable(input.newPassword);
  await limit(changeAttemptLimiter, `change:${input.user.id}`);

  if (!input.user.passwordHash) {
    // No password to replace for Google or portal accounts.
    throw new EmailAuthError(
      "This account signs in without a password, so there is none to change.",
      "invalid_credentials"
    );
  }

  const ok = await verifyPassword(
    input.currentPassword,
    input.user.passwordHash
  );
  if (!ok) {
    throw new EmailAuthError(
      "That current password is not right.",
      "invalid_credentials"
    );
  }

  // A no-op would still revoke sessions, so refuse it.
  if (input.currentPassword === input.newPassword) {
    throw new EmailAuthError(
      "That is the password you already have — pick a different one.",
      "weak_password"
    );
  }

  await db.setPasswordHash(
    input.user.id,
    await hashPassword(input.newPassword)
  );

  // Old reset links must stop working.
  await db.invalidateEmailAuthTokens(input.user.id, "reset_password");

  await changeAttemptLimiter.reset(`change:${input.user.id}`);
}
