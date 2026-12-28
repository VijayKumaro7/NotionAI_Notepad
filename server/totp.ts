/**
 * TOTP (RFC 6238): constant-time comparison, single-use steps, secrets
 * encrypted under JWT_SECRET.
 */

import { deriveKey, secretsInOrder } from "./_core/signingSecrets";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "crypto";

/** Seconds per TOTP step. */
export const TOTP_STEP_SECONDS = 30;

/** Digits in a generated code. */
export const TOTP_DIGITS = 6;

/** One step either side, for clock drift. */
export const TOTP_WINDOW = 1;

/** Recovery codes handed out when two-step verification is switched on. */
export const RECOVERY_CODE_COUNT = 10;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32, no padding — what authenticator apps expect in a secret. */
export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(encoded: string): Buffer {
  const normalized = encoded
    .toUpperCase()
    .replace(/=+$/, "")
    .replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new Error(`Invalid base32 character: ${char}`);
    }

    value = (value << 5) | index;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/** Twenty bytes, per RFC 4226. */
export function generateSecret(): string {
  return base32Encode(randomBytes(20));
}

/** HOTP (RFC 4226) for an explicit counter. */
export function hotp(
  secret: string,
  counter: number,
  digits = TOTP_DIGITS
): string {
  const key = base32Decode(secret);

  // The counter is eight bytes, big-endian. writeBigUInt64BE rather than
  // arithmetic, so counters past 2^32 stay correct.
  const counterBytes = Buffer.alloc(8);
  counterBytes.writeBigUInt64BE(BigInt(counter));

  // SHA-1 is required by authenticator apps; HMAC does not depend on collision
  // resistance (see SECURITY.md).
  const digest = createHmac("sha1", key).update(counterBytes).digest();

  // Dynamic truncation: the low nibble of the last byte picks the offset.
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  return String(binary % 10 ** digits).padStart(digits, "0");
}

/** The time step a timestamp falls in. */
export function timeStep(atMs = Date.now()): number {
  return Math.floor(atMs / 1000 / TOTP_STEP_SECONDS);
}

/** The code for a given moment. */
export function totp(secret: string, atMs = Date.now()): string {
  return hotp(secret, timeStep(atMs));
}

/** Length-safe constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "utf8");
  const bufferB = Buffer.from(b, "utf8");

  // timingSafeEqual throws on length mismatch.
  if (bufferA.length !== bufferB.length) {
    timingSafeEqual(bufferA, bufferA);
    return false;
  }

  return timingSafeEqual(bufferA, bufferB);
}

export type VerifyResult =
  /** The step the code matched. Store it; reject anything at or below it next time. */
  { valid: true; step: number } | { valid: false };

/** `lastUsedStep` makes codes single use. */
export function verifyTotp(
  secret: string,
  code: string,
  options: { atMs?: number; window?: number; lastUsedStep?: number | null } = {}
): VerifyResult {
  const {
    atMs = Date.now(),
    window = TOTP_WINDOW,
    lastUsedStep = null,
  } = options;

  const submitted = code.replace(/\s+/g, "");
  if (!/^\d+$/.test(submitted) || submitted.length !== TOTP_DIGITS) {
    return { valid: false };
  }

  const current = timeStep(atMs);

  for (let offset = -window; offset <= window; offset++) {
    const step = current + offset;
    if (step < 0) continue;
    if (lastUsedStep !== null && step <= lastUsedStep) continue;

    if (safeEqual(hotp(secret, step), submitted)) {
      return { valid: true, step };
    }
  }

  return { valid: false };
}

/** The issuer appears twice because apps differ. */
export function otpauthUrl(options: {
  secret: string;
  account: string;
  issuer: string;
}): string {
  const label = `${options.issuer}:${options.account}`;
  const params = new URLSearchParams({
    secret: options.secret,
    issuer: options.issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });

  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

/** Grouped for reading aloud. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = [];

  for (let i = 0; i < count; i++) {
    // randomInt rather than randomBytes % n: the modulo would bias the last few
    // characters of the alphabet towards never appearing.
    const chars = Array.from(
      { length: 10 },
      () => "abcdefghjkmnpqrstuvwxyz23456789"[randomInt(31)]
    ).join("");
    codes.push(`${chars.slice(0, 5)}-${chars.slice(5)}`);
  }

  return codes;
}

/**
 * A single SHA-256 suffices for random codes; do not use this for
 * passwords.
 */
export function hashRecoveryCode(code: string): string {
  return createHmac("sha256", secretKey("recovery-codes"))
    .update(normalizeRecoveryCode(code))
    .digest("hex");
}

/** Hashes under the current and previous secrets. */
export function recoveryCodeHashes(code: string): string[] {
  return secretKeys("recovery-codes").map(key =>
    createHmac("sha256", key).update(normalizeRecoveryCode(code)).digest("hex")
  );
}

/** Accepts the code however it was typed — spaces, case, hyphen or not. */
export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** HKDF gives each purpose its own key. */
function secretKey(purpose: string): Buffer {
  const secret = process.env.JWT_SECRET ?? "";
  if (!secret) {
    throw new Error(
      "JWT_SECRET is required for two-step verification: it derives the key that encrypts TOTP secrets"
    );
  }

  return deriveKey(secret, purpose);
}

/** Current then previous; write with the first only. */
function secretKeys(purpose: string): Buffer[] {
  secretKey(purpose);
  return secretsInOrder().map(secret => deriveKey(secret, purpose));
}

/** AES-256-GCM, `v1.<nonce>.<tag>.<ciphertext>`. */
export function encryptSecret(plaintext: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey("totp-secret"), nonce);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);

  return [
    "v1",
    nonce.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

/** Reverse of encryptSecret. Throws if the payload was altered — GCM authenticates. */
export function decryptSecret(stored: string): string {
  return decryptSecretAged(stored).plaintext;
}

/** `current: false` means it should be re-sealed. */
export function decryptSecretAged(stored: string): {
  plaintext: string;
  current: boolean;
} {
  const [version, nonce, tag, ciphertext] = stored.split(".");
  if (version !== "v1" || !nonce || !tag || !ciphertext) {
    throw new Error("Unrecognised encrypted secret format");
  }

  const keys = secretKeys("totp-secret");
  let lastError: unknown;
  for (let i = 0; i < keys.length; i++) {
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        keys[i],
        Buffer.from(nonce, "base64url")
      );
      decipher.setAuthTag(Buffer.from(tag, "base64url"));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(ciphertext, "base64url")),
        decipher.final(),
      ]).toString("utf8");
      return { plaintext, current: i === 0 };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
