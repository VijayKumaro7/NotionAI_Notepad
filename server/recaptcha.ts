/** reCAPTCHA verification: success, hostname and v3 score. */

import { ENV } from "./_core/env";
import { outboundSignal } from "./_core/outbound";

const SITEVERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";

/** Minimum v3 score. */
const MIN_SCORE = 0.5;

export class RecaptchaError extends Error {
  constructor(
    message: string,
    readonly reason: "failed" | "unavailable"
  ) {
    super(message);
    this.name = "RecaptchaError";
  }
}

export function isRecaptchaConfigured(): boolean {
  return Boolean(ENV.recaptchaSiteKey && ENV.recaptchaSecretKey);
}

/** Served at runtime, not through VITE_, so rotation needs no rebuild. */
export function recaptchaSiteKey(): string | null {
  return isRecaptchaConfigured() ? ENV.recaptchaSiteKey : null;
}

type SiteVerifyResponse = {
  success?: boolean;
  score?: number;
  hostname?: string;
  "error-codes"?: string[];
};

/** Throws unless the token passes. */
export async function verifyRecaptcha(
  token: string,
  remoteIp?: string
): Promise<void> {
  if (!isRecaptchaConfigured()) return;

  if (!token) {
    throw new RecaptchaError(
      "Confirm you are not a robot and try again.",
      "failed"
    );
  }

  const body = new URLSearchParams({
    secret: ENV.recaptchaSecretKey,
    response: token,
  });
  // Optional, and only helps Google's own scoring. Left off when unknown rather
  // than sent as an empty string.
  if (remoteIp) body.set("remoteip", remoteIp);

  let response: Response;
  try {
    response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      signal: outboundSignal(),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
  } catch (error) {
    // Fail closed, so blocking Google cannot disable the check.
    console.error("[reCAPTCHA] siteverify unreachable", error);
    throw new RecaptchaError(
      "Could not check that you are human just now. Try again in a moment.",
      "unavailable"
    );
  }

  if (!response.ok) {
    console.error("[reCAPTCHA] siteverify returned", response.status);
    throw new RecaptchaError(
      "Could not check that you are human just now. Try again in a moment.",
      "unavailable"
    );
  }

  const result = (await response
    .json()
    .catch(() => null)) as SiteVerifyResponse | null;

  if (!result?.success) {
    // Log error codes; never return them.
    console.warn(
      "[reCAPTCHA] rejected:",
      result?.["error-codes"] ?? "no response body"
    );
    throw new RecaptchaError(
      "That did not pass the robot check. Try again.",
      "failed"
    );
  }

  assertOurHostname(result.hostname);

  // Present only for a v3 key. `typeof` rather than a truthiness test, because
  // a score of 0 — the most bot-like answer there is — is falsy.
  if (typeof result.score === "number" && result.score < MIN_SCORE) {
    console.warn("[reCAPTCHA] score below threshold:", result.score);
    throw new RecaptchaError(
      "That did not pass the robot check. Try again.",
      "failed"
    );
  }
}

/** Check the hostname too, in case domain verification is off. */
function assertOurHostname(hostname: string | undefined): void {
  if (!ENV.isProduction || !ENV.publicOrigin || !hostname) return;

  let expected: string;
  try {
    expected = new URL(ENV.publicOrigin).hostname;
  } catch {
    return;
  }

  if (hostname !== expected) {
    console.warn(
      `[reCAPTCHA] token came from ${hostname}, expected ${expected}`
    );
    throw new RecaptchaError(
      "That did not pass the robot check. Try again.",
      "failed"
    );
  }
}
