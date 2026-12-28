/** `decide` is the one rule shared by memory and database stores. */

import { createHash, createHmac, hkdfSync } from "crypto";

export type Bucket = {
  count: number;
  /** When the current window ends. */
  resetAt: number;
  /** Set once the cap is hit; attempts are refused until this passes. */
  lockedUntil: number;
};

export type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterMs: number };

export type RateLimitOptions = {
  /** Attempts permitted per window. */
  limit: number;
  /** Window length. */
  windowMs: number;
  /** How long to refuse everything once the cap is hit. Defaults to windowMs. */
  lockoutMs?: number;
};

/** What a key that has never been seen looks like. */
export const EMPTY_BUCKET: Bucket = { count: 0, resetAt: 0, lockedUntil: 0 };

/** Check lockout before window, or a lockout resets early. */
export function decide(
  bucket: Bucket | undefined,
  options: RateLimitOptions,
  now: number
): { result: RateLimitResult; bucket: Bucket } {
  const current = bucket ?? EMPTY_BUCKET;

  if (current.lockedUntil > now) {
    return {
      result: { allowed: false, retryAfterMs: current.lockedUntil - now },
      bucket: current,
    };
  }

  if (now >= current.resetAt) {
    return {
      result: { allowed: true, remaining: options.limit - 1 },
      bucket: { count: 1, resetAt: now + options.windowMs, lockedUntil: 0 },
    };
  }

  if (current.count >= options.limit) {
    const lockedUntil = now + (options.lockoutMs ?? options.windowMs);
    return {
      result: { allowed: false, retryAfterMs: lockedUntil - now },
      bucket: { ...current, lockedUntil },
    };
  }

  const count = current.count + 1;
  return {
    result: { allowed: true, remaining: options.limit - count },
    bucket: { ...current, count },
  };
}

/** True once a bucket can no longer affect any answer. */
export const isFinished = (bucket: Bucket, now: number) =>
  now >= bucket.resetAt && now >= bucket.lockedUntil;

/* -------------------------------------------------------------------------- *
 * This process's memory
 * -------------------------------------------------------------------------- */

export class MemoryStore {
  private buckets = new Map<string, Bucket>();

  hit(key: string, options: RateLimitOptions, now: number): RateLimitResult {
    this.evictExpired(now);

    const { result, bucket } = decide(this.buckets.get(key), options, now);
    this.buckets.set(key, bucket);
    return result;
  }

  delete(key: string): void {
    this.buckets.delete(key);
  }

  /** Stops unbounded growth. */
  private evictExpired(now: number): void {
    for (const [key, bucket] of Array.from(this.buckets.entries())) {
      if (isFinished(bucket, now)) this.buckets.delete(key);
    }
  }
}

/* -------------------------------------------------------------------------- *
 * Shared storage
 * -------------------------------------------------------------------------- */

/** One row, locked for the length of a transaction. */
export interface RateLimitTx {
  /** The row for this key, created empty if it is not there, and locked. */
  lock(keyHash: string): Promise<Bucket>;
  save(keyHash: string, bucket: Bucket): Promise<void>;
  remove(keyHash: string): Promise<void>;
}

export interface RateLimitRows {
  transact<T>(work: (tx: RateLimitTx) => Promise<T>): Promise<T>;
}

/** Read, decide and write under one row lock. */
export function sharedHit(
  rows: RateLimitRows,
  keyHash: string,
  options: RateLimitOptions,
  now: number
): Promise<RateLimitResult> {
  return rows.transact(async tx => {
    const { result, bucket } = decide(await tx.lock(keyHash), options, now);
    await tx.save(keyHash, bucket);
    return result;
  });
}

export function sharedReset(
  rows: RateLimitRows,
  keyHash: string
): Promise<void> {
  return rows.transact(tx => tx.remove(keyHash));
}

/** Keys are stored as keyed hashes, scoped by limiter name. */
export function hashKey(name: string, key: string): string {
  const secret = process.env.JWT_SECRET ?? "";
  if (!secret) {
    return createHash("sha256").update(`${name}\0${key}`).digest("hex");
  }

  const derived = Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(secret, "utf8"),
      Buffer.alloc(0),
      "rate-limit-key",
      32
    )
  );
  return createHmac("sha256", derived).update(`${name}\0${key}`).digest("hex");
}
