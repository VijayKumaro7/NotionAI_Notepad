import { AXIOS_TIMEOUT_MS, COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { ForbiddenError } from "@shared/_core/errors";
import axios, { type AxiosInstance } from "axios";
import { parseCookie } from "cookie";
import type { Request } from "express";
import { TRPCError } from "@trpc/server";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "../../drizzle/schema";
import * as db from "../db";
import { ENV } from "./env";
import { AUDIENCE, hasAudience } from "./tokenAudience";
import { withEachSecret } from "./signingSecrets";
import { checkSession } from "../sessionStore";
import type {
  ExchangeTokenRequest,
  ExchangeTokenResponse,
  GetUserInfoResponse,
  GetUserInfoWithJwtRequest,
  GetUserInfoWithJwtResponse,
} from "./types/manusTypes";
// Utility function
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

/**
 * `pending_2fa` means only the first factor passed and is refused by
 * authenticateRequest. No scope means `full`.
 */
export type SessionScope = "full" | "pending_2fa";

export type SessionPayload = {
  openId: string;
  appId: string;
  name: string;
  scope?: SessionScope;
  /** The `userSessions` row id; required at authentication. */
  sid?: string;
};

export type VerifiedSession = {
  openId: string;
  appId: string;
  name: string;
  scope: SessionScope;
  sid: string | null;
};

/** How long the half-signed-in state lasts. */
export const PENDING_SESSION_MS = 10 * 60 * 1000;

const EXCHANGE_TOKEN_PATH = `/webdev.v1.WebDevAuthPublicService/ExchangeToken`;
const GET_USER_INFO_PATH = `/webdev.v1.WebDevAuthPublicService/GetUserInfo`;
const GET_USER_INFO_WITH_JWT_PATH = `/webdev.v1.WebDevAuthPublicService/GetUserInfoWithJwt`;

class OAuthService {
  constructor(private client: ReturnType<typeof axios.create>) {
    console.log("[OAuth] Initialized with baseURL:", ENV.oAuthServerUrl);
    if (!ENV.oAuthServerUrl) {
      console.error(
        "[OAuth] ERROR: OAUTH_SERVER_URL is not configured! Set OAUTH_SERVER_URL environment variable."
      );
    }
  }

  async getTokenByCode(
    code: string,
    redirectUri: string
  ): Promise<ExchangeTokenResponse> {
    const payload: ExchangeTokenRequest = {
      clientId: ENV.appId,
      grantType: "authorization_code",
      code,
      redirectUri,
    };

    const { data } = await this.client.post<ExchangeTokenResponse>(
      EXCHANGE_TOKEN_PATH,
      payload
    );

    return data;
  }

  async getUserInfoByToken(
    token: ExchangeTokenResponse
  ): Promise<GetUserInfoResponse> {
    const { data } = await this.client.post<GetUserInfoResponse>(
      GET_USER_INFO_PATH,
      {
        accessToken: token.accessToken,
      }
    );

    return data;
  }
}

const createOAuthHttpClient = (): AxiosInstance =>
  axios.create({
    baseURL: ENV.oAuthServerUrl,
    timeout: AXIOS_TIMEOUT_MS,
  });

class SDKServer {
  private readonly client: AxiosInstance;
  private readonly oauthService: OAuthService;

  constructor(client: AxiosInstance = createOAuthHttpClient()) {
    this.client = client;
    this.oauthService = new OAuthService(this.client);
  }

  private deriveLoginMethod(
    platforms: unknown,
    fallback: string | null | undefined
  ): string | null {
    if (fallback && fallback.length > 0) return fallback;
    if (!Array.isArray(platforms) || platforms.length === 0) return null;
    const set = new Set<string>(
      platforms.filter((p): p is string => typeof p === "string")
    );
    if (set.has("REGISTERED_PLATFORM_EMAIL")) return "email";
    if (set.has("REGISTERED_PLATFORM_GOOGLE")) return "google";
    if (set.has("REGISTERED_PLATFORM_APPLE")) return "apple";
    if (
      set.has("REGISTERED_PLATFORM_MICROSOFT") ||
      set.has("REGISTERED_PLATFORM_AZURE")
    )
      return "microsoft";
    if (set.has("REGISTERED_PLATFORM_GITHUB")) return "github";
    const first = Array.from(set)[0];
    return first ? first.toLowerCase() : null;
  }

  /** Exchange an OAuth code for an access token. */
  async exchangeCodeForToken(
    code: string,
    redirectUri: string
  ): Promise<ExchangeTokenResponse> {
    return this.oauthService.getTokenByCode(code, redirectUri);
  }

  /** Get user info for an access token. */
  async getUserInfo(accessToken: string): Promise<GetUserInfoResponse> {
    const data = await this.oauthService.getUserInfoByToken({
      accessToken,
    } as ExchangeTokenResponse);
    const loginMethod = this.deriveLoginMethod(
      (data as any)?.platforms,
      (data as any)?.platform ?? data.platform ?? null
    );
    return {
      ...(data as any),
      platform: loginMethod,
      loginMethod,
    } as GetUserInfoResponse;
  }

  private parseCookies(cookieHeader: string | undefined) {
    if (!cookieHeader) {
      return new Map<string, string>();
    }

    const parsed = parseCookie(cookieHeader);
    return new Map(Object.entries(parsed));
  }

  private getSessionSecret() {
    const secret = ENV.cookieSecret;
    return new TextEncoder().encode(secret);
  }

  /** Create a session token for an openId. */
  async createSessionToken(
    openId: string,
    options: {
      expiresInMs?: number;
      name?: string;
      scope?: SessionScope;
      sid?: string;
    } = {}
  ): Promise<string> {
    return this.signSession(
      {
        openId,
        appId: ENV.appId,
        name: options.name || "",
        scope: options.scope,
        sid: options.sid,
      },
      options
    );
  }

  async signSession(
    payload: SessionPayload,
    options: { expiresInMs?: number } = {}
  ): Promise<string> {
    // Without appId every later call would fail.
    if (!isNonEmptyString(payload.appId)) {
      // The detail names a server setting, so it goes to the log; the error is
      // what reaches the browser.
      console.error(
        "[Auth] VITE_APP_ID is not set, so a session cannot be issued. Set it on the server; a token minted without it is rejected on every request."
      );
      // Thrown by hand, with no cause, so the formatter in trpc.ts leaves the
      // message alone.
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Sign-in is unavailable: the server is misconfigured.",
      });
    }
    const issuedAt = Date.now();
    const expiresInMs = options.expiresInMs ?? ONE_YEAR_MS;
    const expirationSeconds = Math.floor((issuedAt + expiresInMs) / 1000);
    const secretKey = this.getSessionSecret();

    return new SignJWT({
      openId: payload.openId,
      appId: payload.appId,
      name: payload.name,
      scope: payload.scope ?? "full",
      ...(payload.sid ? { sid: payload.sid } : {}),
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setAudience(AUDIENCE.session)
      .setExpirationTime(expirationSeconds)
      .sign(secretKey);
  }

  async verifySession(
    cookieValue: string | undefined | null,
    // Quiet, for per-request callers.
    options: { quiet?: boolean } = {}
  ): Promise<VerifiedSession | null> {
    const warn = options.quiet ? () => {} : console.warn;
    if (!cookieValue) {
      warn("[Auth] Missing session cookie");
      return null;
    }

    try {
      // A session signed under JWT_SECRET_PREVIOUS is still a session: sign-ins
      // last a year, and rotating the secret should not end all of them.
      const { value: verified } = await withEachSecret(
        key => jwtVerify(cookieValue, key, { algorithms: ["HS256"] }),
        {
          JWT_SECRET: ENV.cookieSecret,
          JWT_SECRET_PREVIOUS: ENV.cookieSecretPrevious,
        }
      );
      const { payload } = verified;
      // Old tokens lack an audience; other audiences are refused.
      if (!hasAudience(payload, AUDIENCE.session, { allowLegacy: true })) {
        warn("[Auth] Token was not issued as a session");
        return null;
      }
      const { openId, appId, name, scope, sid } = payload as Record<
        string,
        unknown
      >;

      // The name may be empty, but must be a string.
      if (
        !isNonEmptyString(openId) ||
        !isNonEmptyString(appId) ||
        typeof name !== "string"
      ) {
        warn("[Auth] Session payload missing required fields");
        return null;
      }

      // An unrecognised scope is treated as pending rather than full. A token
      // whose claims we cannot read should get less access, not more.
      const resolvedScope: SessionScope =
        scope === undefined || scope === "full" ? "full" : "pending_2fa";

      return {
        openId,
        appId,
        name,
        scope: resolvedScope,
        sid: isNonEmptyString(sid) ? sid : null,
      };
    } catch (error) {
      warn("[Auth] Session verification failed", String(error));
      return null;
    }
  }

  /** The session cookie's value, whatever scope it carries. */
  readSessionCookie(req: Request): string | undefined {
    return this.parseCookies(req.headers.cookie).get(COOKIE_NAME);
  }

  /** The half-signed-in session, for /login. Null for full sessions. */
  async readPendingSession(
    req: Request
  ): Promise<{ openId: string; name: string; sid: string } | null> {
    const session = await this.verifySession(this.readSessionCookie(req));
    if (!session || session.scope !== "pending_2fa" || !session.sid) {
      return null;
    }

    // Check the row, so a pending sign-in can be revoked.
    const check = await checkSession(session.sid);
    if (!check.ok || check.scope !== "pending_2fa") return null;

    return { openId: session.openId, name: session.name, sid: session.sid };
  }

  async getUserInfoWithJwt(
    jwtToken: string
  ): Promise<GetUserInfoWithJwtResponse> {
    const payload: GetUserInfoWithJwtRequest = {
      jwtToken,
      projectId: ENV.appId,
    };

    const { data } = await this.client.post<GetUserInfoWithJwtResponse>(
      GET_USER_INFO_WITH_JWT_PATH,
      payload
    );

    const loginMethod = this.deriveLoginMethod(
      (data as any)?.platforms,
      (data as any)?.platform ?? data.platform ?? null
    );
    return {
      ...(data as any),
      platform: loginMethod,
      loginMethod,
    } as GetUserInfoWithJwtResponse;
  }

  /**
   * Checks signature, then scope, then the session row. A token without
   * `sid` is refused.
   */
  async authenticateRequest(req: Request): Promise<User> {
    const cookies = this.parseCookies(req.headers.cookie);
    const sessionCookie = cookies.get(COOKIE_NAME);
    const session = await this.verifySession(sessionCookie);

    if (!session) {
      throw ForbiddenError("Invalid session cookie");
    }

    // Stops half-signed-in tokens reaching protected procedures.
    if (session.scope !== "full") {
      throw ForbiddenError("Two-step verification is not complete");
    }

    if (!session.sid) {
      throw ForbiddenError("Session cannot be verified");
    }

    const check = await checkSession(session.sid);
    if (!check.ok) {
      throw ForbiddenError("Session is no longer valid");
    }

    // Check the row's scope too; the cookie may be stale.
    if (check.scope !== "full") {
      throw ForbiddenError("Two-step verification is not complete");
    }

    // The row's user id is authoritative.
    const user = await db.getUserById(check.userId);

    if (!user) {
      // The account was deleted while a session was live. Nothing to sync and
      // nothing to sign in as.
      throw ForbiddenError("User not found");
    }

    if (needsActivityWrite(user, ENV.ownerOpenId)) {
      await db.upsertUser({
        openId: user.openId,
        lastSignedIn: new Date(),
      });
    }

    return user;
  }
}

/** How often `lastSignedIn` is rewritten. */
export const ACTIVITY_WRITE_INTERVAL_MS = 5 * 60 * 1000;

/** Upsert also grants the owner admin, so do not skip it then. */
export function needsActivityWrite(
  user: Pick<User, "openId" | "role" | "lastSignedIn">,
  ownerOpenId: string,
  now: number = Date.now()
): boolean {
  if (ownerOpenId && user.openId === ownerOpenId && user.role !== "admin") {
    return true;
  }
  const last = user.lastSignedIn ? new Date(user.lastSignedIn).getTime() : 0;
  // A clock that moved backwards makes the difference negative; write rather
  // than leave a timestamp in the future that nothing would ever correct.
  const age = now - last;
  return !(age >= 0 && age < ACTIVITY_WRITE_INTERVAL_MS);
}

export const sdk = new SDKServer();
