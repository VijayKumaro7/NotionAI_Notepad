/**
 * Account deletion rules: a typed phrase (intent), then the strongest
 * factor the account has (identity).
 */

import { CONFIRMATION_PHRASE, matchesConfirmation } from "@shared/account";
import { emitAccessChanged } from "./accessEvents";
import * as db from "./db";
import { accountDeleteLimiter } from "./rateLimit";
import { verifyPassword } from "./password";
import * as backups from "./storage";
import * as twoFactor from "./twoFactor";

export { CONFIRMATION_PHRASE, matchesConfirmation };

export type DeletionProof = "two_factor_code" | "password" | "session";

export class AccountDeletionError extends Error {
  constructor(
    message: string,
    readonly reason:
      "not_confirmed" | "invalid_password" | "rate_limited" | "unavailable",
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "AccountDeletionError";
  }
}

export type DeletionSummary = {
  notes: number;
  conversations: number;
  backups: number;
};

/** What the dialog must ask for. */
export async function requiredProof(user: {
  id: number;
  passwordHash: string | null;
}): Promise<DeletionProof> {
  const status = await twoFactor.getStatus(user.id);
  if (status.enabled) return "two_factor_code";
  if (user.passwordHash) return "password";
  return "session";
}

/**
 * Delete S3 backups first, while the rows can still name them. The same
 * identity can sign up again.
 */
export async function deleteAccount(
  user: { id: number; passwordHash: string | null },
  input: { confirmation: string; code?: string; password?: string }
): Promise<DeletionSummary> {
  // Phrase check precedes the limiter; typos should not count.
  if (!matchesConfirmation(input.confirmation)) {
    throw new AccountDeletionError(
      `Type "${CONFIRMATION_PHRASE}" to confirm.`,
      "not_confirmed"
    );
  }

  await limit(user.id);

  const proof = await requiredProof(user);

  if (proof === "two_factor_code") {
    // Throws TwoFactorError, which already says the right thing about a wrong
    // code and about being locked out. Rewrapping it would lose the difference.
    await twoFactor.verifySecondFactor(user.id, input.code ?? "");
  } else if (proof === "password") {
    const ok = await verifyPassword(
      input.password ?? "",
      user.passwordHash ?? ""
    );
    if (!ok) {
      throw new AccountDeletionError(
        "That password is not right.",
        "invalid_password"
      );
    }
  }

  const backupsDeleted = await backups.deleteAllBackups(user.id);

  const erased = await db.deleteAccountData(user.id);
  if (!erased) {
    throw new AccountDeletionError(
      "The account store is unavailable, so nothing was deleted. Try again shortly.",
      "unavailable"
    );
  }

  await accountDeleteLimiter.reset(key(user.id));
  emitAccessChanged({ userId: user.id });

  return { ...erased, backups: backupsDeleted };
}

const key = (userId: number) => `account-delete:${userId}`;

async function limit(userId: number): Promise<void> {
  const result = await accountDeleteLimiter.check(key(userId));
  if (!result.allowed) {
    throw new AccountDeletionError(
      "Too many attempts. Try again later.",
      "rate_limited",
      result.retryAfterMs
    );
  }
}
