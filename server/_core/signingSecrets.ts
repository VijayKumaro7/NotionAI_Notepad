import { hkdfSync } from "node:crypto";
import { errors } from "jose";

/** Current secret, then JWT_SECRET_PREVIOUS, so rotation signs nobody out. */
export function secretsInOrder(env: NodeJS.ProcessEnv = process.env): string[] {
  const current = env.JWT_SECRET ?? "";
  const previous = env.JWT_SECRET_PREVIOUS ?? "";
  const out: string[] = [];
  if (current) out.push(current);
  if (previous && previous !== current) out.push(previous);
  return out;
}

/** The same derivation every purpose-scoped key uses, from a given secret. */
export function deriveKey(secret: string, purpose: string): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(secret, "utf8"),
      Buffer.alloc(0),
      purpose,
      32
    )
  );
}

/** Try each secret. Only a signature mismatch moves to the next. */
export async function withEachSecret<T>(
  attempt: (key: Uint8Array) => Promise<T>,
  env: NodeJS.ProcessEnv = process.env
): Promise<{ value: T; current: boolean }> {
  const secrets = secretsInOrder(env);
  let lastError: unknown = new Error("No signing secret is configured");
  for (let i = 0; i < secrets.length; i++) {
    try {
      const value = await attempt(new TextEncoder().encode(secrets[i]));
      return { value, current: i === 0 };
    } catch (error) {
      lastError = error;
      if (!(error instanceof errors.JWSSignatureVerificationFailed))
        throw error;
    }
  }
  throw lastError;
}
