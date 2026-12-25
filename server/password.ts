/**
 * scrypt, with parameters stored in each hash so the cost can be raised
 * (`needsRehash`).
 */

import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@shared/password";

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>;

/** About 64MB per hash (OWASP floor). */
const PARAMS = { N: 2 ** 16, r: 8, p: 1 } as const;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;

// scrypt refuses to allocate past maxmem, and its default (32MB) is below what
// these parameters need — without raising it, hashing throws instead of running.
const MAX_MEM = 256 * 1024 * 1024;

/** Re-exported from shared/password.ts, which the client can import. */
export { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH };

const b64 = (buffer: Buffer) => buffer.toString("base64url");

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, {
    ...PARAMS,
    maxmem: MAX_MEM,
  });

  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${b64(salt)}$${b64(derived)}`;
}

/** False, never a throw, for malformed hashes. */
export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const parsed = parseHash(stored);
  if (!parsed) return false;

  let derived: Buffer;
  try {
    derived = await scrypt(
      password.normalize("NFKC"),
      parsed.salt,
      KEY_LENGTH,
      {
        N: parsed.N,
        r: parsed.r,
        p: parsed.p,
        maxmem: MAX_MEM,
      }
    );
  } catch {
    // Parameters out of range for this runtime — treat as a failed check.
    return false;
  }

  // Equal lengths by construction above, but timingSafeEqual throws rather than
  // returning false on a mismatch, so the guard stays.
  if (derived.length !== parsed.hash.length) return false;
  return timingSafeEqual(derived, parsed.hash);
}

/** True when `stored` was made with weaker parameters than we now use. */
export function needsRehash(stored: string): boolean {
  const parsed = parseHash(stored);
  if (!parsed) return true;

  return (
    parsed.N < PARAMS.N ||
    parsed.r < PARAMS.r ||
    parsed.p < PARAMS.p ||
    parsed.hash.length < KEY_LENGTH
  );
}

type ParsedHash = {
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
};

function parseHash(stored: string): ParsedHash | null {
  if (typeof stored !== "string") return null;

  const parts = stored.split("$");
  if (parts.length !== 6) return null;

  const [scheme, rawN, rawR, rawP, rawSalt, rawHash] = parts;
  if (scheme !== "scrypt") return null;

  const N = Number(rawN);
  const r = Number(rawR);
  const p = Number(rawP);

  // N must be a power of two above 1; scrypt rejects anything else, and a
  // silly value from a tampered row should not reach the KDF at all.
  if (!Number.isInteger(N) || N < 2 || (N & (N - 1)) !== 0) return null;
  if (!Number.isInteger(r) || r < 1 || r > 64) return null;
  if (!Number.isInteger(p) || p < 1 || p > 16) return null;

  const salt = Buffer.from(rawSalt, "base64url");
  const hash = Buffer.from(rawHash, "base64url");
  if (salt.length < 8) return null;

  // Digest length is pinned: PBKDF2 output is prefix-stable, so truncated
  // hashes would verify.
  if (hash.length !== KEY_LENGTH) return null;

  return { N, r, p, salt, hash };
}
