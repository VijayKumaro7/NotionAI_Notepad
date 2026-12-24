/**
 * Attempt limiter, counted in the database (in memory if it fails). The
 * per-address flood limits are deliberately per process.
 */

import { getRateLimitRows } from "./db";
import { createLogThrottle } from "./_core/logThrottle";
import {
  MemoryStore,
  hashKey,
  sharedHit,
  sharedReset,
  type RateLimitOptions,
  type RateLimitResult,
  type RateLimitRows,
} from "./rateLimitStore";

export type { RateLimitOptions, RateLimitResult } from "./rateLimitStore";

export type RateLimiterConfig = RateLimitOptions & {
  /** Names the limiter in the shared table; never rename. */
  name: string;
  /** False keeps the count in this process only. See the note above. */
  shared?: boolean;
  /** Where the shared table is found; the database unless a test says so. */
  rows?: () => Promise<RateLimitRows | null | undefined>;
};

const fallbackLog = createLogThrottle({
  limit: 1,
  windowMs: 60_000,
  onSuppressed: (_key, count) =>
    console.error(
      `[RateLimit] ${count} more attempts were counted in memory while the shared table was unavailable`
    ),
});

export class RateLimiter {
  private memory = new MemoryStore();

  constructor(private config: RateLimiterConfig) {}

  private async rows(): Promise<RateLimitRows | null> {
    if (this.config.shared === false) return null;
    return (await (this.config.rows ?? getRateLimitRows)()) ?? null;
  }

  /** Call before doing the work. */
  async check(key: string, now = Date.now()): Promise<RateLimitResult> {
    try {
      const rows = await this.rows();
      if (rows) {
        return await sharedHit(
          rows,
          hashKey(this.config.name, key),
          this.config,
          now
        );
      }
    } catch (error) {
      if (fallbackLog.allow("fallback")) {
        console.error(
          `[RateLimit] Shared counts unavailable for ${this.config.name}; counting in memory`,
          error
        );
      }
    }

    return this.memory.hit(key, this.config, now);
  }

  /** Call after success. */
  async reset(key: string): Promise<void> {
    this.memory.delete(key);

    try {
      const rows = await this.rows();
      if (rows) await sharedReset(rows, hashKey(this.config.name, key));
    } catch (error) {
      if (fallbackLog.allow("fallback")) {
        console.error(
          `[RateLimit] Could not clear shared counts for ${this.config.name}`,
          error
        );
      }
    }
  }
}

/** Sign-in code attempts. */
export const twoFactorVerifyLimiter = new RateLimiter({
  name: "twoFactorVerifyLimiter",
  limit: 5,
  windowMs: 15 * 60 * 1000,
});

/** Looser: the caller already has a session. */
export const twoFactorManageLimiter = new RateLimiter({
  name: "twoFactorManageLimiter",
  limit: 10,
  windowMs: 10 * 60 * 1000,
});

/** A spending cap on AI drafting. */
export const aiDraftLimiter = new RateLimiter({
  name: "aiDraftLimiter",
  limit: 20,
  windowMs: 10 * 60 * 1000,
});

/** Spending cap: each turn resends the conversation. */
export const chatLimiter = new RateLimiter({
  name: "chatLimiter",
  limit: 30,
  windowMs: 10 * 60 * 1000,
});

/** Tightest: each call ships audio to a paid service. */
export const voiceTranscribeLimiter = new RateLimiter({
  name: "voiceTranscribeLimiter",
  limit: 15,
  windowMs: 10 * 60 * 1000,
});

/** Per account; also caps scrypt memory. */
export const signInLimiter = new RateLimiter({
  name: "signInLimiter",
  limit: 10,
  windowMs: 15 * 60 * 1000,
});

/** Per address, against password spraying. */
export const signInByOriginLimiter = new RateLimiter({
  name: "signInByOriginLimiter",
  limit: 30,
  windowMs: 15 * 60 * 1000,
});

/** Each registration sends an email. */
export const registerLimiter = new RateLimiter({
  name: "registerLimiter",
  limit: 5,
  windowMs: 60 * 60 * 1000,
});

/** Keyed on the account address, against reset-mail flooding. */
export const resetRequestLimiter = new RateLimiter({
  name: "resetRequestLimiter",
  limit: 5,
  windowMs: 60 * 60 * 1000,
});

/** A cost cap on exports. */
export const accountExportLimiter = new RateLimiter({
  name: "accountExportLimiter",
  limit: 10,
  windowMs: 10 * 60 * 1000,
});

/** Limits guessing the deletion proof with a stolen session. */
export const accountDeleteLimiter = new RateLimiter({
  name: "accountDeleteLimiter",
  limit: 5,
  windowMs: 60 * 60 * 1000,
});

/** Limits guessing the current password with a stolen session. */
export const changeAttemptLimiter = new RateLimiter({
  name: "changeAttemptLimiter",
  limit: 5,
  windowMs: 60 * 60 * 1000,
});

/** A cost cap on session endpoints. */
export const sessionManageLimiter = new RateLimiter({
  name: "sessionManageLimiter",
  limit: 60,
  windowMs: 10 * 60 * 1000,
});

/** Bounds backup cost. */
export const backupLimiter = new RateLimiter({
  name: "backupLimiter",
  limit: 10,
  windowMs: 60 * 60 * 1000,
});

/** Limits probing which addresses have accounts. */
export const inviteLimiter = new RateLimiter({
  name: "inviteLimiter",
  limit: 20,
  windowMs: 60 * 60 * 1000,
});

/** A high global cap per email, so strangers cannot lock the owner out. */
export const signInByEmailLimiter = new RateLimiter({
  name: "signInByEmailLimiter",
  limit: 60,
  windowMs: 60 * 60 * 1000,
});
