/**
 * Messages for failed redirect sign-ins (`auth_error` from the portal,
 * `error` from Google). signInErrors.test.ts fails on an unexplained
 * reason.
 */

/** In the order they are checked. Only ever one arrives at a time. */
export const SIGN_IN_ERROR_PARAMS = ["auth_error", "error"] as const;

const FALLBACK = "Sign-in failed. Try again.";

/**
 * Vague where detail would help an attacker; specific where the owner needs
 * it.
 */
export const SIGN_IN_ERROR_MESSAGES: Record<string, string> = {
  // Sent by both flows.
  missing_code: "Sign-in was cancelled or the link expired. Try again.",
  callback_failed: FALLBACK,

  // The Manus portal.
  no_account:
    "That account is missing an ID we need. Try a different sign-in method.",

  // Google, from the routes.
  google_unavailable:
    "Google sign-in is not available on this server. Try another method.",
  google_declined: "Google sign-in was cancelled.",
  rate_limited:
    "Too many sign-in attempts from your network. Wait a few minutes and try again.",

  // Google, from the flow itself.
  not_configured:
    "Google sign-in is not available on this server. Try another method.",
  bad_state:
    "That sign-in attempt is no longer valid. Start again from this page.",
  exchange_failed: "Google could not complete the sign-in. Try again.",
  bad_token: "Google's reply could not be verified. Try again.",
  unverified_email:
    "Google has not verified that email address. Verify it with Google, then try again.",
  already_linked:
    "That email is already linked to a different Google account. Sign in with the account you used before.",
};

export type SignInError = {
  /** Which parameter carried it, so a caller can say where it came from. */
  param: (typeof SIGN_IN_ERROR_PARAMS)[number];
  reason: string;
  message: string;
};

/** The failure named in a query string, if it names one. */
export function readSignInError(search: string): SignInError | null {
  const params = new URLSearchParams(search);

  for (const param of SIGN_IN_ERROR_PARAMS) {
    const reason = params.get(param);
    if (!reason) continue;

    return {
      param,
      reason,
      message: SIGN_IN_ERROR_MESSAGES[reason] ?? FALLBACK,
    };
  }

  return null;
}

/**
 * Strip the failure parameters so a reload or copied URL does not repeat
 * the message.
 */
export function withoutSignInError(search: string): string {
  const params = new URLSearchParams(search);

  for (const param of SIGN_IN_ERROR_PARAMS) params.delete(param);

  const query = params.toString();
  return query ? `?${query}` : "";
}
