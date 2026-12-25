/**
 * Google sign-in via OIDC with a verified ID token. state blocks login
 * CSRF, PKCE protects the code, nonce binds the token; all in a signed
 * short-lived cookie.
 */

import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { SignJWT, createRemoteJWKSet, jwtVerify } from "jose";
import { AUDIENCE, hasAudience } from "./_core/tokenAudience";
import { ENV } from "./_core/env";
import { outboundSignal } from "./_core/outbound";

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_URL = new URL("https://www.googleapis.com/oauth2/v3/certs");

/** The whole round trip should take a person seconds, not hours. */
export const FLOW_TTL_MS = 10 * 60 * 1000;

export class GoogleAuthError extends Error {
  constructor(
    message: string,
    readonly reason:
      | "not_configured"
      | "bad_state"
      | "exchange_failed"
      | "bad_token"
      | "unverified_email"
      | "already_linked"
  ) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

export function isGoogleConfigured(): boolean {
  return Boolean(
    ENV.googleClientId && ENV.googleClientSecret && ENV.publicOrigin
  );
}

function assertConfigured(): void {
  if (!isGoogleConfigured()) {
    throw new GoogleAuthError(
      "Google sign-in is not configured on this server.",
      "not_configured"
    );
  }
}

/** Built from PUBLIC_ORIGIN, not the request. */
export function redirectUri(): string {
  return new URL("/api/auth/google/callback", ENV.publicOrigin).toString();
}

// Cached across calls: jose refetches on key rotation by itself, and building a
// new set per sign-in would fetch Google's keys on every attempt.
const googleKeys = createRemoteJWKSet(GOOGLE_JWKS_URL);

const base64url = (buffer: Buffer) => buffer.toString("base64url");

export type FlowSecrets = {
  state: string;
  nonce: string;
  codeVerifier: string;
};

export function createFlowSecrets(): FlowSecrets {
  return {
    state: base64url(randomBytes(32)),
    nonce: base64url(randomBytes(32)),
    // RFC 7636 allows 43-128 characters; 32 random bytes base64url is 43.
    codeVerifier: base64url(randomBytes(32)),
  };
}

/** S256, never `plain` — a plain verifier in the URL protects nothing. */
export function codeChallenge(codeVerifier: string): string {
  return base64url(createHash("sha256").update(codeVerifier).digest());
}

/** Flow secrets in a short signed JWT; not a session. */
export async function sealFlow(
  secrets: FlowSecrets,
  key: Uint8Array
): Promise<string> {
  return new SignJWT({ ...secrets })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setAudience(AUDIENCE.googleFlow)
    .setExpirationTime(Math.floor((Date.now() + FLOW_TTL_MS) / 1000))
    .sign(key);
}

export async function openFlow(
  sealed: string | undefined,
  key: Uint8Array
): Promise<FlowSecrets> {
  if (!sealed) {
    throw new GoogleAuthError("Sign-in did not start here.", "bad_state");
  }

  try {
    const { payload } = await jwtVerify(sealed, key, { algorithms: ["HS256"] });
    // Required, with no legacy allowance: this cookie lives ten minutes.
    if (!hasAudience(payload, AUDIENCE.googleFlow)) {
      throw new Error("wrong audience");
    }
    const { state, nonce, codeVerifier } = payload as Record<string, unknown>;

    if (
      typeof state !== "string" ||
      typeof nonce !== "string" ||
      typeof codeVerifier !== "string"
    ) {
      throw new Error("missing fields");
    }

    return { state, nonce, codeVerifier };
  } catch {
    throw new GoogleAuthError(
      "That sign-in attempt expired. Try again.",
      "bad_state"
    );
  }
}

/** Same key as sessions, so rotation ends pending flows too. */
export function flowSecret(): Uint8Array {
  if (!ENV.cookieSecret) {
    throw new GoogleAuthError(
      "JWT_SECRET is not set, so the sign-in flow cannot be signed.",
      "not_configured"
    );
  }
  return new TextEncoder().encode(ENV.cookieSecret);
}

/** Constant-time, and length-safe: timingSafeEqual throws on a length mismatch. */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function authorizeUrl(secrets: FlowSecrets): string {
  assertConfigured();

  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", ENV.googleClientId);
  url.searchParams.set("redirect_uri", redirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", secrets.state);
  url.searchParams.set("nonce", secrets.nonce);
  url.searchParams.set("code_challenge", codeChallenge(secrets.codeVerifier));
  url.searchParams.set("code_challenge_method", "S256");
  // Ask for an account each time rather than silently reusing whichever one the
  // browser is already signed into.
  url.searchParams.set("prompt", "select_account");

  return url.toString();
}

export type GoogleIdentity = {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
};

/** Everything returned is verified, including the nonce. */
export async function exchangeCode(input: {
  code: string;
  codeVerifier: string;
  nonce: string;
}): Promise<GoogleIdentity> {
  assertConfigured();

  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      signal: outboundSignal(),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: input.code,
        client_id: ENV.googleClientId,
        client_secret: ENV.googleClientSecret,
        redirect_uri: redirectUri(),
        grant_type: "authorization_code",
        code_verifier: input.codeVerifier,
      }),
    });
  } catch (error) {
    throw new GoogleAuthError(
      `Could not reach Google: ${String(error)}`,
      "exchange_failed"
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new GoogleAuthError(
      `Google refused the code exchange: ${response.status} ${detail}`.trim(),
      "exchange_failed"
    );
  }

  const body = (await response.json().catch(() => null)) as {
    id_token?: unknown;
  } | null;

  if (!body || typeof body.id_token !== "string") {
    throw new GoogleAuthError("Google returned no ID token.", "bad_token");
  }

  return verifyIdToken(body.id_token, input.nonce);
}

export async function verifyIdToken(
  idToken: string,
  expectedNonce: string
): Promise<GoogleIdentity> {
  let payload: Record<string, unknown>;
  try {
    // Always verify signature, issuer, audience and expiry.
    const verified = await jwtVerify(idToken, googleKeys, {
      issuer: GOOGLE_ISSUERS,
      audience: ENV.googleClientId,
      algorithms: ["RS256"],
    });
    payload = verified.payload as Record<string, unknown>;
  } catch (error) {
    throw new GoogleAuthError(
      `Google's ID token did not verify: ${String(error)}`,
      "bad_token"
    );
  }

  if (
    typeof payload.nonce !== "string" ||
    !sameSecret(payload.nonce, expectedNonce)
  ) {
    throw new GoogleAuthError(
      "That sign-in response does not match the request.",
      "bad_token"
    );
  }

  const sub = payload.sub;
  const email = payload.email;
  if (typeof sub !== "string" || !sub || typeof email !== "string" || !email) {
    throw new GoogleAuthError(
      "Google's ID token was missing fields.",
      "bad_token"
    );
  }

  // Require a verified address.
  const emailVerified = payload.email_verified === true;
  if (!emailVerified) {
    throw new GoogleAuthError(
      "Google has not verified that email address.",
      "unverified_email"
    );
  }

  return {
    sub,
    email: email.toLowerCase(),
    emailVerified,
    name: typeof payload.name === "string" ? payload.name : null,
  };
}

/**
 * Match on `sub` first. Attach to a locally verified account; an unverified
 * one is claimed and its password cleared.
 */
export async function resolveGoogleAccount(
  identity: GoogleIdentity,
  store: {
    getUserByGoogleSub: (
      sub: string
    ) => Promise<{ id: number; openId: string; name: string | null } | null>;
    getUserByEmail: (email: string) => Promise<{
      id: number;
      openId: string;
      name: string | null;
      emailVerifiedAt: Date | null;
    } | null>;
    linkGoogleSub: (userId: number, sub: string) => Promise<boolean>;
    claimAccountForGoogle: (userId: number, sub: string) => Promise<boolean>;
    insertUser: (user: {
      openId: string;
      googleSub: string;
      email: string;
      name: string | null;
      emailVerifiedAt: Date;
      loginMethod: string;
      lastSignedIn: Date;
    }) => Promise<{ id: number; openId: string; name: string | null } | null>;
    touchLastSignedIn: (userId: number) => Promise<void>;
  }
): Promise<{ id: number; openId: string; name: string | null }> {
  const bySub = await store.getUserByGoogleSub(identity.sub);
  if (bySub) {
    await store.touchLastSignedIn(bySub.id);
    return bySub;
  }

  const byEmail = await store.getUserByEmail(identity.email);
  if (byEmail) {
    // If the conditional update applies nothing, the account has another Google
    // id: refuse.
    const attached = byEmail.emailVerifiedAt
      ? await store.linkGoogleSub(byEmail.id, identity.sub)
      : await store.claimAccountForGoogle(byEmail.id, identity.sub);

    if (!attached) {
      // A distinct reason, since retrying cannot help.
      throw new GoogleAuthError(
        "That email is already linked to a different Google account.",
        "already_linked"
      );
    }

    await store.touchLastSignedIn(byEmail.id);
    return byEmail;
  }

  const created = await store.insertUser({
    openId: `google:${identity.sub}`,
    googleSub: identity.sub,
    email: identity.email,
    name: identity.name,
    emailVerifiedAt: new Date(),
    loginMethod: "google",
    lastSignedIn: new Date(),
  });

  if (!created) {
    // Lost a race with a simultaneous first sign-in for this identity; the
    // unique index refused the row, so read back the winner.
    const winner =
      (await store.getUserByGoogleSub(identity.sub)) ??
      (await store.getUserByEmail(identity.email));
    if (!winner) {
      throw new GoogleAuthError(
        "Could not create the account.",
        "exchange_failed"
      );
    }
    return winner;
  }

  return created;
}
