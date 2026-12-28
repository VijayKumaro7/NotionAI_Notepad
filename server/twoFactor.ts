/**
 * Two-step rules: setup (unconfirmed), enable (proves the code), verify at
 * sign-in, disable (needs a code).
 */

import { waitMinutes } from "./_core/retryText";
import * as db from "./db";
import { twoFactorManageLimiter, twoFactorVerifyLimiter } from "./rateLimit";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  decryptSecretAged,
  hashRecoveryCode,
  recoveryCodeHashes,
  normalizeRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from "./totp";

export const ISSUER = "Notepad AI";

/** Try the current and previous secrets. */
async function consumeAnyRecoveryCode(
  userId: number,
  code: string
): Promise<boolean> {
  for (const hash of recoveryCodeHashes(code)) {
    if (await db.consumeRecoveryCode(userId, hash)) return true;
  }
  return false;
}

export class TwoFactorError extends Error {
  constructor(
    message: string,
    readonly reason:
      "not_enrolled" | "already_enabled" | "invalid_code" | "rate_limited",
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "TwoFactorError";
  }
}

export type TwoFactorStatus = {
  enabled: boolean;
  /** A secret exists but no code has proved it yet. */
  pendingSetup: boolean;
  recoveryCodesRemaining: number;
};

export async function getStatus(userId: number): Promise<TwoFactorStatus> {
  const record = await db.getTwoFactor(userId);

  if (!record) {
    return { enabled: false, pendingSetup: false, recoveryCodesRemaining: 0 };
  }

  const enabled = record.confirmedAt !== null;

  return {
    enabled,
    pendingSetup: !enabled,
    recoveryCodesRemaining: enabled
      ? await db.countUnusedRecoveryCodes(userId)
      : 0,
  };
}

/** Refused while enabled, so a stolen session cannot swap the factor. */
export async function beginEnrollment(user: {
  id: number;
  email: string | null;
  name: string | null;
}): Promise<{ secret: string; otpauthUrl: string }> {
  const existing = await db.getTwoFactor(user.id);
  if (existing?.confirmedAt) {
    throw new TwoFactorError(
      "Two-step verification is already on. Turn it off first to set up a new device.",
      "already_enabled"
    );
  }

  const secret = generateSecret();
  await db.upsertTwoFactorSecret(user.id, encryptSecret(secret));

  return {
    secret,
    otpauthUrl: otpauthUrl({
      secret,
      account: user.email || user.name || `user-${user.id}`,
      issuer: ISSUER,
    }),
  };
}

/** Recovery codes are only returned here. */
export async function completeEnrollment(
  userId: number,
  code: string
): Promise<{ recoveryCodes: string[] }> {
  await limitManagement(userId);

  const record = await db.getTwoFactor(userId);
  if (!record) {
    throw new TwoFactorError(
      "Start the setup again — there is no secret to confirm.",
      "not_enrolled"
    );
  }
  if (record.confirmedAt) {
    throw new TwoFactorError(
      "Two-step verification is already on.",
      "already_enabled"
    );
  }

  const result = verifyTotp(decryptSecret(record.secret), code, {
    lastUsedStep: record.lastUsedStep,
  });
  if (!result.valid) {
    throw new TwoFactorError(
      "That code is not right. Check your authenticator app and try again.",
      "invalid_code"
    );
  }

  const codes = generateRecoveryCodes();
  await db.confirmTwoFactor(userId, result.step, codes.map(hashRecoveryCode));
  await twoFactorManageLimiter.reset(manageKey(userId));

  return { recoveryCodes: codes };
}

/** Accepts TOTP or a recovery code, without saying which failed. */
export async function verifySecondFactor(
  userId: number,
  code: string
): Promise<{ usedRecoveryCode: boolean }> {
  await limitVerification(userId);

  const record = await db.getTwoFactor(userId);
  if (!record?.confirmedAt) {
    throw new TwoFactorError(
      "Two-step verification is not set up for this account.",
      "not_enrolled"
    );
  }

  const sealed = decryptSecretAged(record.secret);
  const totpResult = verifyTotp(sealed.plaintext, code, {
    lastUsedStep: record.lastUsedStep,
  });

  if (totpResult.valid) {
    // Claiming the step is atomic.
    const claimed = await db.claimTwoFactorStep(userId, totpResult.step);
    if (!claimed) {
      throw new TwoFactorError(
        "That code is not right. Try again, or use a recovery code.",
        "invalid_code"
      );
    }

    // Re-seal after rotation; failure only delays it.
    if (!sealed.current) {
      await db
        .resealTwoFactorSecret(userId, encryptSecret(sealed.plaintext))
        .catch(() => {});
    }

    await twoFactorVerifyLimiter.reset(verifyKey(userId));
    return { usedRecoveryCode: false };
  }

  const normalized = normalizeRecoveryCode(code);
  if (normalized.length === 10) {
    const consumed = await consumeAnyRecoveryCode(userId, code);
    if (consumed) {
      await twoFactorVerifyLimiter.reset(verifyKey(userId));
      return { usedRecoveryCode: true };
    }
  }

  throw new TwoFactorError(
    "That code is not right. Try again, or use a recovery code.",
    "invalid_code"
  );
}

/** Requires a current code. */
export async function disable(userId: number, code: string): Promise<void> {
  await limitManagement(userId);
  await requireCurrentCode(userId, code);
  await db.disableTwoFactor(userId);
  await twoFactorManageLimiter.reset(manageKey(userId));
}

/** Replace the recovery codes, invalidating whatever was issued before. */
export async function regenerateRecoveryCodes(
  userId: number,
  code: string
): Promise<{ recoveryCodes: string[] }> {
  await limitManagement(userId);
  await requireCurrentCode(userId, code);
  await twoFactorManageLimiter.reset(manageKey(userId));

  return { recoveryCodes: await issueRecoveryCodes(userId) };
}

async function requireCurrentCode(userId: number, code: string): Promise<void> {
  const record = await db.getTwoFactor(userId);
  if (!record?.confirmedAt) {
    throw new TwoFactorError(
      "Two-step verification is not on for this account.",
      "not_enrolled"
    );
  }

  const sealed = decryptSecretAged(record.secret);
  const result = verifyTotp(sealed.plaintext, code, {
    lastUsedStep: record.lastUsedStep,
  });

  if (result.valid) {
    // Same conditional claim as the sign-in path: a code that another request
    // already spent must not also authorise this one.
    if (await db.claimTwoFactorStep(userId, result.step)) {
      // Same opportunity as verifySecondFactor's: a valid code just proved
      // this account can still open its secret, which is exactly the moment
      // to move it off JWT_SECRET_PREVIOUS. Without this, an account whose
      // only post-rotation 2FA action is disabling or regenerating codes —
      // never signing in again with a fresh code — never reseals, and is
      // left stuck once the previous secret is eventually removed.
      if (!sealed.current) {
        await db
          .resealTwoFactorSecret(userId, encryptSecret(sealed.plaintext))
          .catch(() => {});
      }
      return;
    }
    throw new TwoFactorError("That code is not right.", "invalid_code");
  }

  const normalized = normalizeRecoveryCode(code);
  if (normalized.length === 10) {
    const consumed = await consumeAnyRecoveryCode(userId, code);
    if (consumed) return;
  }

  throw new TwoFactorError("That code is not right.", "invalid_code");
}

async function issueRecoveryCodes(userId: number): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await db.replaceRecoveryCodes(userId, codes.map(hashRecoveryCode));
  return codes;
}

const verifyKey = (userId: number) => `2fa-verify:${userId}`;
const manageKey = (userId: number) => `2fa-manage:${userId}`;

async function limitVerification(userId: number): Promise<void> {
  const result = await twoFactorVerifyLimiter.check(verifyKey(userId));
  if (result.allowed) return;

  throw new TwoFactorError(
    `Too many attempts. Try again in ${waitMinutes(result.retryAfterMs)}.`,
    "rate_limited",
    result.retryAfterMs
  );
}

async function limitManagement(userId: number): Promise<void> {
  const result = await twoFactorManageLimiter.check(manageKey(userId));
  if (result.allowed) return;

  throw new TwoFactorError(
    `Too many attempts. Try again in ${waitMinutes(result.retryAfterMs)}.`,
    "rate_limited",
    result.retryAfterMs
  );
}
