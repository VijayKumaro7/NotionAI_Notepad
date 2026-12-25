import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import mysql from "mysql2";
import { parseTrustedProxyHops } from "../demoLimit";
import { ENV } from "./env";
import {
  DEFAULT_CHAT_MODEL,
  DEFAULT_FORGE_API_URL,
  DEFAULT_TRANSCRIPTION_MODEL,
} from "./forge";

type Checked = Pick<typeof ENV, "databaseUrl" | "appId" | "cookieSecret"> &
  Partial<
    Pick<
      typeof ENV,
      | "port"
      | "cookieSecretPrevious"
      | "nodeEnv"
      | "nodeTlsRejectUnauthorized"
      | "nodeExtraCaCerts"
      | "awsCaBundle"
      | "proxyHops"
      | "webConcurrency"
      | "nodeAppInstance"
      | "httpProxy"
      | "httpsProxy"
      | "nodeUseEnvProxy"
      | "allProxy"
      | "noProxy"
      | "publicOrigin"
      | "publicOriginVar"
      | "demoLimitSalt"
      | "chatServiceSecret"
      | "s3Bucket"
      | "s3Region"
      | "s3Endpoint"
      | "s3AccessKeyId"
      | "s3SecretAccessKey"
      | "awsAccessKeyId"
      | "awsSecretAccessKey"
      | "awsSessionToken"
      | "awsRegion"
      | "awsDefaultRegion"
      | "awsProfile"
      | "awsUseFipsEndpoint"
      | "awsUseDualstackEndpoint"
      | "awsS3UsEast1RegionalEndpoint"
      | "awsEndpointUrl"
      | "awsEndpointUrlS3"
      | "awsIgnoreEndpointUrls"
      | "awsRequestChecksumCalculation"
      | "awsResponseChecksumValidation"
      | "awsMaxAttempts"
      | "awsRetryMode"
      | "awsDefaultsMode"
      | "awsEc2MetadataDisabled"
      | "awsContainerCredentialsUri"
      | "awsContainerCredentialsRelativeUri"
      | "awsContainerCredentialsFullUri"
      | "awsContainerAuthorizationTokenFile"
      | "awsConfigFile"
      | "awsCredentialsFile"
      | "awsWebIdentityTokenFile"
      | "awsRoleArn"
      | "emailApiUrl"
      | "emailApiKey"
      | "emailFrom"
      | "googleClientId"
      | "googleClientSecret"
      | "oAuthServerUrl"
      | "oauthPortalUrl"
      | "forgeApiKey"
      | "ownerOpenId"
      | "forgeApiUrl"
      | "recaptchaSiteKey"
      | "recaptchaSecretKey"
      | "forgeTranscriptionModel"
      | "viteVariableNames"
      | "forgeModel"
      | "forgeApiUrl"
    >
  >;

// parseInt is lenient and can bind the wrong port, so require plain digits.
export function portProblem(raw: string): string | null {
  if (raw === "") {
    return null;
  }
  const value = raw.trim();
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    return "PORT is set but is not a whole number from 1 to 65535, so the server would bind a different port than the one asked for, or fail to listen at all. Set it to digits only, for example 5000, or unset it to use 3000.";
  }
  return null;
}

// getDb swallows a bad URL and runs without a database, so refuse it at boot.
// The value holds the password.
const DATABASE_URL_ADVICE =
  "Expected mysql://user:password@host:3306/dbname, with any @ or / in the password written as %40 or %2F, and no quotes around the value.";

export function databaseUrlProblem(raw: string): string | null {
  const value = raw.trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    const quoted = /^["']|["']$/.test(value);
    return `DATABASE_URL is set but is not a valid URL${quoted ? " (it begins or ends with a quote, which is usually pasted in by mistake)" : ""}, so the server would run with no database and nobody could sign in. ${DATABASE_URL_ADVICE}`;
  }
  if (url.protocol !== "mysql:" && url.protocol !== "mysql2:") {
    return `DATABASE_URL does not use the mysql:// scheme, and this server only talks to MySQL, so every query would fail. ${DATABASE_URL_ADVICE}`;
  }
  if (url.pathname.replace(/\//g, "") === "") {
    return `DATABASE_URL does not name a database, so every query would fail with "No database selected". ${DATABASE_URL_ADVICE}`;
  }
  return null;
}

// Ask mysql2 itself whether it accepts the URL (no connection is opened).
// `ssl=true` throws; `ssl={}` verifies; `rejectUnauthorized:false` does not.
type DatabaseDriverView =
  { ok: false } | { ok: true; host: string; tls: boolean; verified: boolean };

function viewThroughDriver(raw: string): DatabaseDriverView {
  let pool: ReturnType<typeof mysql.createPool> | undefined;
  try {
    pool = mysql.createPool(raw.trim());
    // `connectionConfig` is what the driver resolved from the URL, and the only
    // place the parsed ssl setting is visible; its typings leave it out.
    const { connectionConfig: config } = (
      pool as unknown as {
        config: {
          connectionConfig: {
            host?: string;
            ssl?: { rejectUnauthorized?: boolean } | false;
          };
        };
      }
    ).config;
    const ssl = config.ssl || undefined;
    return {
      ok: true,
      host: String(config.host ?? ""),
      tls: Boolean(ssl),
      verified: Boolean(ssl) && ssl?.rejectUnauthorized !== false,
    };
  } catch {
    return { ok: false };
  } finally {
    pool?.end(() => undefined);
  }
}

// Fatal, since getDb would silently run without a database.
export function databaseDriverProblem(raw: string): string | null {
  if (databaseUrlProblem(raw) !== null) return null;
  if (viewThroughDriver(raw).ok) return null;

  return `The MySQL driver refuses DATABASE_URL, so the server would run with no database and nobody could sign in. The usual cause is an ssl parameter: ssl=true is not accepted. Use ssl=%7B%7D for TLS with certificate checking, or a profile name such as "Amazon RDS". ${DATABASE_URL_ADVICE}`;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

// Production warnings only: some private databases have no TLS.
export function databaseTlsWarnings(
  raw: string,
  production: boolean
): string[] {
  if (!production || databaseUrlProblem(raw) !== null) return [];

  const view = viewThroughDriver(raw);
  if (!view.ok || LOOPBACK_HOSTS.has(view.host.toLowerCase())) return [];

  if (!view.tls) {
    return [
      "DATABASE_URL does not ask for TLS, so everything this server sends to MySQL — password hashes, session rows, the readable copy of every published note, saved chats — crosses the network unencrypted. If the database is only reachable over a private network that is a choice; otherwise add ssl=%7B%7D (TLS with certificate checking) or a profile name such as ssl=Amazon%20RDS.",
    ];
  }

  if (!view.verified) {
    return [
      'DATABASE_URL turns TLS on but with "rejectUnauthorized": false, so the connection is encrypted but the server it reaches is never checked: anyone who can sit between this server and the database can present their own certificate and read everything. Remove rejectUnauthorized, or set it to true, and give the driver the CA if the database uses a private one.',
    ];
  }

  return [];
}

// With a database, a missing JWT_SECRET or app id breaks sign-in, so refuse to
// start.
export function configProblems(env: Checked = ENV): string[] {
  const problems: string[] = [];
  const canSignIn = env.databaseUrl.trim() !== "";

  const badPort = portProblem(env.port ?? "");
  if (badPort) {
    problems.push(badPort);
  }

  const badUrl = canSignIn ? databaseUrlProblem(env.databaseUrl) : null;
  if (badUrl) {
    problems.push(badUrl);
  }

  const refusedUrl = canSignIn ? databaseDriverProblem(env.databaseUrl) : null;
  if (refusedUrl) {
    problems.push(refusedUrl);
  }

  if (canSignIn && env.cookieSecret.trim() === "") {
    problems.push(
      "JWT_SECRET is not set, but DATABASE_URL is, so this server can sign people in and has no key to sign their sessions with: the first sign-in would fail. Set JWT_SECRET to a long random value (for example `openssl rand -hex 32`) and keep it stable, because changing it signs everyone out and invalidates every two-step enrolment."
    );
  }

  if (canSignIn && env.appId.trim() === "") {
    problems.push(
      'VITE_APP_ID is not set, but DATABASE_URL is, so this server can sign people in and every session it issued would be refused on the next request. Set VITE_APP_ID (see the README, "Configuration"), or unset DATABASE_URL to run without accounts.'
    );
  }

  return problems;
}

// Shorter is almost certainly a placeholder.
export const MIN_SECRET_LENGTH = 32;

// Placeholder words, matched without separators.
const PLACEHOLDER_WORDS = [
  "changeme",
  "secret",
  "password",
  "passwd",
  "example",
  "default",
  "placeholder",
  "replace",
  "yourkey",
  "qwerty",
  "letmein",
  "admin",
];

// Fewer distinct characters means a pattern.
const MIN_DISTINCT_CHARACTERS = 8;

// A run like `abcdefgh` or `12345678`. The longest in 50,000 random secrets of
// each common format was 6.
const MAX_SEQUENTIAL_RUN = 7;

function longestSequentialRun(secret: string): number {
  let best = 1;
  let up = 1;
  let down = 1;
  for (let i = 1; i < secret.length; i++) {
    const step = secret.charCodeAt(i) - secret.charCodeAt(i - 1);
    up = step === 1 ? up + 1 : 1;
    down = step === -1 ? down + 1 : 1;
    best = Math.max(best, up, down);
  }
  return best;
}

// The whole secret is one short unit repeated.
function isRepeatedUnit(secret: string): boolean {
  for (let size = 1; size <= secret.length / 2; size++) {
    let repeats = true;
    for (let i = size; i < secret.length; i++) {
      if (secret[i] !== secret[i - size]) {
        repeats = false;
        break;
      }
    }
    if (repeats) return true;
  }
  return false;
}

// Flags obviously guessable secrets; cannot prove one strong. Never echoes any
// of it.
export function secretWeaknesses(secret: string): string[] {
  const weaknesses: string[] = [];
  const normalised = secret.toLowerCase().replace(/[\s._-]/g, "");

  if (PLACEHOLDER_WORDS.some(word => normalised.includes(word))) {
    weaknesses.push("contains a common placeholder word");
  }
  if (new Set(secret).size < MIN_DISTINCT_CHARACTERS) {
    weaknesses.push("uses very few different characters");
  }
  if (isRepeatedUnit(secret)) {
    weaknesses.push("is a short pattern repeated");
  }
  if (longestSequentialRun(secret) > MAX_SEQUENTIAL_RUN) {
    weaknesses.push("contains a long run of consecutive characters");
  }

  return weaknesses;
}

// App ids have no format, so only warn about obvious paste mistakes.
const PLACEHOLDER_APP_IDS = [
  "changeme",
  "placeholder",
  "yourappid",
  "replaceme",
  "appid",
  "viteappid",
  "undefined",
  "null",
];

export function appIdWeaknesses(appId: string): string[] {
  const found: string[] = [];
  if (/\s/.test(appId)) {
    found.push("contains whitespace");
  }
  if (/^["'`]|["'`]$/.test(appId.trim())) {
    found.push("is wrapped in quotes");
  }
  if (appId.includes("://")) {
    found.push("looks like a URL");
  }
  if (/^<.*>$/.test(appId.trim())) {
    found.push("is a template placeholder in angle brackets");
  }
  const bare = appId.toLowerCase().replace(/[\s._\-"'`<>]/g, "");
  if (PLACEHOLDER_APP_IDS.includes(bare)) {
    found.push("is a placeholder name, not an id");
  }
  return found;
}

// Only exactly "production" enables production behaviour, so warn otherwise.
const NON_PRODUCTION_EFFECTS =
  "Everything but exactly `production` runs in non-production mode, where session cookies are Secure only when the request itself arrived over https, plain http is not redirected, the Content-Security-Policy is the relaxed development one, X-Forwarded-For is not trusted (so every client behind a proxy shares one address for rate limiting), and the reCAPTCHA hostname is not checked. Set NODE_ENV=production for a deployment (`pnpm start` does) or NODE_ENV=development for local work.";

export function nodeEnvWarning(raw: string): string | null {
  if (raw === "production" || raw === "development") {
    return null;
  }
  if (raw === "") {
    return `NODE_ENV is not set, so this server runs in non-production mode. ${NON_PRODUCTION_EFFECTS}`;
  }
  const lookalike = ["prod", "production"].includes(raw.trim().toLowerCase());
  return lookalike
    ? `NODE_ENV looks like production but is not exactly \`production\`, the only spelling the server recognises, so it runs in non-production mode. ${NON_PRODUCTION_EFFECTS}`
    : `NODE_ENV is neither \`production\` nor \`development\`, so this server runs in non-production mode. ${NON_PRODUCTION_EFFECTS}`;
}

// Too few proxy hops shares one rate-limit bucket; too many lets callers pick
// their address. Warn on odd values or more than 3.
const MAX_PLAUSIBLE_PROXY_HOPS = 3;
const PROXY_HOPS_ADVICE =
  "Set it to the number of reverse proxies in front of this server: 1 for Render or a single nginx, 2 with a CDN as well, 0 if clients reach it directly.";

export function proxyHopsWarning(
  raw: string,
  production: boolean
): string | null {
  if (raw === "") {
    return null;
  }
  const read = parseTrustedProxyHops(raw, production);
  if (raw.trim() === "") {
    return `TRUSTED_PROXY_HOPS is only whitespace, which is read as 0 where an empty value would mean the default, so every client behind a proxy shares one rate-limit address. ${PROXY_HOPS_ADVICE}`;
  }
  if (!/^\d+$/.test(raw.trim())) {
    return `TRUSTED_PROXY_HOPS is not a whole number written in digits, so the server reads it as ${read}. ${PROXY_HOPS_ADVICE}`;
  }
  if (read > MAX_PLAUSIBLE_PROXY_HOPS) {
    return `TRUSTED_PROXY_HOPS is ${read}, more proxies than most deployments have. Counting that far back from the end of X-Forwarded-For reaches text the caller wrote unless that many proxies really are in front, and then anyone can pick their own address for the rate limits. ${PROXY_HOPS_ADVICE}`;
  }
  return null;
}

// axios and fetch treat proxy variables differently: fetch needs
// NODE_USE_ENV_PROXY=1 and the S3 client ignores them. ALL_PROXY is read only
// by axios. With the flag and a non-URL value Node dies before this runs.
// Values are never echoed.
export function outboundProxyWarnings(
  httpProxy: string,
  httpsProxy: string,
  nodeUseEnvProxy: string,
  allProxy = ""
): string[] {
  return [
    ...httpAndHttpsProxyWarnings(httpProxy, httpsProxy, nodeUseEnvProxy),
    ...allProxyWarnings(allProxy, httpsProxy, nodeUseEnvProxy),
  ];
}

function allProxyWarnings(
  allProxy: string,
  httpsProxy: string,
  nodeUseEnvProxy: string
): string[] {
  if (allProxy === "") {
    return [];
  }
  const hasScheme = allProxy.includes("://");
  let usable = false;
  try {
    const url = new URL(hasScheme ? allProxy : `http://${allProxy}`);
    usable = url.protocol === "http:" || url.protocol === "https:";
  } catch {
    usable = false;
  }
  if (!usable) {
    return [
      "ALL_PROXY is not an http:// or https:// proxy address, and axios cannot use it: it fails the portal sign-in's calls with ERR_INVALID_URL for a value that is not a URL and ERR_ASSERTION for socks5:// and the other schemes it cannot speak, or tries to reach a SOCKS address as an HTTP proxy. Node's fetch ignores ALL_PROXY, so the server still starts. Give it as http://host:port, or unset it.",
    ];
  }
  if (nodeUseEnvProxy === "1" && httpsProxy !== "") {
    return [];
  }
  return [
    "ALL_PROXY is read only by axios, so it proxies the portal sign-in and nothing else. Node's fetch ignores it even with NODE_USE_ENV_PROXY=1 (checked on Node 22.22), so the calls for Google sign-in, the AI provider, voice transcription, email, reCAPTCHA and notifications go direct, and so does the S3 backup client. To proxy those too they need HTTPS_PROXY together with NODE_USE_ENV_PROXY=1; ALL_PROXY does not do it. If only the portal sign-in should use the proxy, that is what happens now.",
  ];
}

// axios and fetch mostly match NO_PROXY alike; fetch ignores CIDR and does not
// alias loopback names. Only names are reported.
type ProxyStack = "axios" | "fetch";

function ipv4(host: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (m === null) {
    return null;
  }
  const parts = m.slice(1).map(Number);
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

function isLoopbackHost(host: string): boolean {
  return (
    host === "localhost" || (ipv4(host) !== null && host.startsWith("127."))
  );
}

export function noProxyEntries(noProxy: string): string[] {
  return noProxy
    .toLowerCase()
    .split(/[,\s]+/)
    .filter(entry => entry !== "");
}

export function noProxyExempts(
  entries: string[],
  stack: ProxyStack,
  host: string,
  port: string
): boolean {
  return entries.some(entry => {
    if (entry === "*") {
      return true;
    }
    if (stack === "axios") {
      const cidr = /^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/.exec(entry);
      const address = ipv4(host);
      if (cidr !== null) {
        const base = ipv4(cidr[1]);
        const bits = Number(cidr[2]);
        if (address === null || base === null || bits > 32) {
          return false;
        }
        const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
        return (address & mask) >>> 0 === (base & mask) >>> 0;
      }
    }
    const withPort = /^(.+):(\d+)$/.exec(entry);
    const name = withPort === null ? entry : withPort[1];
    if (withPort !== null && withPort[2] !== port) {
      return false;
    }
    if (name.startsWith("*.")) {
      return host.endsWith(name.slice(1));
    }
    if (name.startsWith(".")) {
      return host.endsWith(name);
    }
    if (stack === "axios" && isLoopbackHost(host) && isLoopbackHost(name)) {
      return true;
    }
    return host === name;
  });
}

export type ProxyTarget = { name: string; url: string; stack: ProxyStack };

export function noProxyWarnings(
  noProxy: string,
  httpProxy: string,
  httpsProxy: string,
  allProxy: string,
  nodeUseEnvProxy: string,
  targets: ProxyTarget[]
): string[] {
  if (httpProxy === "" && httpsProxy === "" && allProxy === "") {
    return [];
  }
  const warnings: string[] = [];
  const entries = noProxyEntries(noProxy);
  const fetchFollows = nodeUseEnvProxy === "1";

  if (entries.length > 0) {
    const dead: string[] = [];
    if (entries.some(entry => entry.includes(";"))) {
      dead.push("entries joined with ; (the whole run becomes one entry)");
    }
    if (entries.some(entry => entry.includes("://"))) {
      dead.push("entries with a scheme such as http://");
    }
    if (entries.some(entry => /\/$/.test(entry))) {
      dead.push("entries ending in /");
    }
    if (entries.some(entry => /^\d+(\.\d+)*\.(\*)?$/.test(entry))) {
      dead.push("IP prefixes such as 10. or 10.*");
    }
    if (dead.length > 0) {
      warnings.push(
        `NO_PROXY has ${dead.join(", ")}, which neither axios nor Node's fetch can match (tested), so those addresses still go to the proxy. Separate entries with commas and give hosts as example.com or .example.com (an IP range written as CIDR works in axios only).`
      );
    }
    if (
      fetchFollows &&
      entries.some(entry => /^\d+\.\d+\.\d+\.\d+\/\d+$/.test(entry))
    ) {
      warnings.push(
        "NO_PROXY has a CIDR range such as 10.0.0.0/8. axios honours it but Node's fetch does not (tested), so the portal sign-in skips the proxy for that range while the calls for the AI provider, email and the rest still go to it. List those hosts by name as well."
      );
    }
  }

  for (const target of targets) {
    let url: URL;
    try {
      url = new URL(target.url);
    } catch {
      continue;
    }
    const secure = url.protocol === "https:";
    if (!secure && url.protocol !== "http:") {
      continue;
    }
    const proxied =
      target.stack === "axios"
        ? (secure ? httpsProxy : httpProxy) !== "" || allProxy !== ""
        : fetchFollows &&
          (secure ? httpsProxy !== "" || httpProxy !== "" : httpProxy !== "");
    if (!proxied) {
      continue;
    }
    const host = url.hostname.toLowerCase();
    const port = url.port !== "" ? url.port : secure ? "443" : "80";
    if (noProxyExempts(entries, target.stack, host, port)) {
      continue;
    }
    if (isLoopbackHost(host)) {
      warnings.push(
        `${target.name} points at this machine, and nothing in NO_PROXY exempts it for ${target.stack === "axios" ? "axios" : "Node's fetch"}, so the request would go to the proxy, which cannot reach this machine's localhost. Add the host to NO_PROXY exactly as it appears in the URL.`
      );
    } else if (
      entries.some(entry => host.endsWith(`.${entry.replace(/:\d+$/, "")}`))
    ) {
      warnings.push(
        `NO_PROXY has an entry for a parent domain of the host in ${target.name}, but a bare example.com does not match api.example.com in axios or Node's fetch (tested; curl does), so that address still goes to the proxy. Write it as .example.com as well.`
      );
    }
  }
  return warnings;
}

function httpAndHttpsProxyWarnings(
  httpProxy: string,
  httpsProxy: string,
  nodeUseEnvProxy: string
): string[] {
  const set = [
    ...(httpProxy !== "" ? ["HTTP_PROXY"] : []),
    ...(httpsProxy !== "" ? ["HTTPS_PROXY"] : []),
  ];
  if (set.length === 0) {
    return [];
  }
  const warnings: string[] = [];

  for (const [name, value] of [
    ["HTTP_PROXY", httpProxy],
    ["HTTPS_PROXY", httpsProxy],
  ] as const) {
    if (value === "") {
      continue;
    }
    let url: URL | null = null;
    try {
      url = new URL(value);
    } catch {
      url = null;
    }
    if (
      url === null ||
      (url.protocol !== "http:" && url.protocol !== "https:")
    ) {
      warnings.push(
        `${name} is not an http:// or https:// URL. axios rejects a value like that with ERR_INVALID_URL, or for a bare host:port assumes the scheme of the address it is calling, and with NODE_USE_ENV_PROXY=1 Node refuses to start at all. Give it as scheme, host and port, for example http://proxy.example.com:3128.`
      );
    }
  }

  if (httpsProxy === "") {
    warnings.push(
      "HTTP_PROXY is set without HTTPS_PROXY. axios (the portal sign-in) uses HTTP_PROXY only for http:// addresses, so for an https:// portal its calls go direct (checked), while Node's fetch with NODE_USE_ENV_PROXY=1 does fall back to HTTP_PROXY for https:// addresses (checked): the two stacks disagree. Set HTTPS_PROXY as well, to the same proxy if that is what you mean."
    );
  }

  const flag = nodeUseEnvProxy.trim().toLowerCase();
  if (nodeUseEnvProxy === "1") {
    return warnings;
  }
  if (flag !== "" && flag !== "0" && flag !== "false") {
    warnings.push(
      `NODE_USE_ENV_PROXY is set to a value Node ignores: only the exact value 1 turns it on (true, TRUE and yes were checked and do nothing). With ${set.join(" / ")} set, the fetch calls for Google sign-in, the AI provider, voice transcription, email, reCAPTCHA and notifications still go direct, and the S3 backup client never reads the proxy variables. Set it to 1, or unset the proxy variables if direct is what you want.`
    );
  } else {
    warnings.push(
      `${set.join(" / ")} is set, but only part of this server's outbound traffic will use it. The portal sign-in (axios) follows it for the matching scheme and honours NO_PROXY, but the fetch calls for Google sign-in, the AI provider, voice transcription, email, reCAPTCHA and notifications ignore it unless NODE_USE_ENV_PROXY=1, and the S3 backup client does not read it. Behind a mandatory egress proxy those direct connections would time out. Set NODE_USE_ENV_PROXY=1 (tested on Node 22.22; older Node may ignore it) if they should use the proxy, or unset the proxy variables if they should not.`
    );
  }
  return warnings;
}

// PUBLIC_ORIGIN builds redirect and email links and drives origin checks; only
// scheme, host and port are used. The value is never echoed.
const LOOPBACK_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];

export function publicOriginWeaknesses(
  raw: string,
  production: boolean
): string[] {
  const value = raw.trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    const quoted = /^["']|["']$/.test(value);
    return [
      `is not a valid absolute URL${quoted ? " (it begins or ends with a quote, usually pasted in by mistake)" : ", it needs a scheme, as in https://notes.example.com"}`,
    ];
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return ["does not use http or https"];
  }

  const found: string[] = [];
  if (url.username !== "" || url.password !== "") {
    found.push(
      "contains a username or password, which would be copied into every link built from it"
    );
  }
  if (
    (url.pathname !== "/" && url.pathname !== "") ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    found.push(
      "has a path, query or fragment, which is ignored because only the scheme, host and port are used"
    );
  }
  const loopback =
    LOOPBACK_HOSTNAMES.includes(url.hostname) ||
    url.hostname.endsWith(".localhost");
  if (production && url.protocol === "http:" && !loopback) {
    found.push(
      "uses http:// in production, so the HTTPS redirect, which targets this origin, sends every visitor back to the same http address in a loop"
    );
  }
  return found;
}

// RENDER_EXTERNAL_URL is judged only when it is the value in use.
export function publicOriginWarning(
  raw: string,
  production: boolean,
  variable: "PUBLIC_ORIGIN" | "RENDER_EXTERNAL_URL" = "PUBLIC_ORIGIN"
): string | null {
  if (raw === "") {
    return null;
  }
  const weaknesses = publicOriginWeaknesses(raw, production);
  if (weaknesses.length === 0) {
    return null;
  }
  if (variable === "RENDER_EXTERNAL_URL") {
    return `RENDER_EXTERNAL_URL looks wrong: it ${weaknesses.join(" and ")}. PUBLIC_ORIGIN is not set, so this is used as the public origin: Google sign-in and the links in email are built from it, and the CSRF check compares request hosts against it. Render sets it to the service's own address, so a value like this most likely means it was overridden by hand; remove the override, or set PUBLIC_ORIGIN, which takes precedence.`;
  }
  return `PUBLIC_ORIGIN looks wrong: it ${weaknesses.join(" and ")}. Google sign-in and the links in email are built from it, and the CSRF check compares request hosts against it, so give it as scheme, host and optional port (for example https://notes.example.com) or leave it unset (on Render it falls back to RENDER_EXTERNAL_URL).`;
}

// DEMO_LIMIT_SALT keys the IP hashes; a guessable salt lets them be reversed.
const SALT_CHANGE_COST =
  "Changing it makes the server forget every recorded demo deadline, so each visitor gets a fresh demo; nothing else is affected.";

export function demoSaltWarnings(salt: string, hasDatabase: boolean): string[] {
  if (salt === "") {
    return [];
  }
  const warnings: string[] = [];
  const why =
    "The demo limit stores an HMAC of each visitor's IP address keyed by it, and there are only about four billion IPv4 addresses, so anyone who can read the demoSessions table can recover the addresses by trial if the salt can be guessed.";
  const fix = `Use something random, for example \`openssl rand -hex 32\`. ${SALT_CHANGE_COST}`;

  if (salt.length < MIN_SECRET_LENGTH) {
    warnings.push(
      `DEMO_LIMIT_SALT is only ${salt.length} characters long. ${why} ${fix}`
    );
  } else {
    const weaknesses = secretWeaknesses(salt);
    if (weaknesses.length > 0) {
      warnings.push(
        `DEMO_LIMIT_SALT looks guessable: it ${weaknesses.join(" and ")}. ${why} ${fix}`
      );
    }
  }
  if (!hasDatabase) {
    warnings.push(
      "DEMO_LIMIT_SALT is set but DATABASE_URL is not, so there is nowhere to record demo deadlines and the 30-minute limit stays browser-only. Set DATABASE_URL, or unset DEMO_LIMIT_SALT."
    );
  }
  return warnings;
}

/** CHAT_SERVICE_SECRET guards writes to saved chats. */
export function chatServiceSecretWarnings(secret: string): string[] {
  const value = secret.trim();
  if (value === "") return [];

  if (value.length < MIN_SECRET_LENGTH) {
    return [
      `CHAT_SERVICE_SECRET is only ${value.length} characters long, so /api/internal/chat-turns stays switched off and the chat service cannot save chats. Use at least ${MIN_SECRET_LENGTH} random characters, for example \`openssl rand -hex 32\`, and set the same value in backend/.env.`,
    ];
  }

  const weaknesses = secretWeaknesses(value);
  return weaknesses.length === 0
    ? []
    : [
        `CHAT_SERVICE_SECRET looks guessable: it ${weaknesses.join(" and ")}. Whoever has it can write turns into any account's saved chats. Use something random, for example \`openssl rand -hex 32\`.`,
      ];
}

// S3 settings only fail at first backup, so check their shape. Credentials are
// not judged (the SDK has other sources). No values are echoed.
const S3_FIX =
  "Cloud backup would fail at the first backup attempt. Give the bucket name alone, for example my-notes-backups; the server keeps its own backups/<user id>/ prefix inside it.";

export function s3BucketWeaknesses(bucket: string): string[] {
  const found: string[] = [];
  if (/\s/.test(bucket)) {
    found.push("contains whitespace");
  }
  if (bucket.includes("://")) {
    found.push("looks like a URL or s3:// path, not a bucket name");
  } else if (/^arn:[^:]*:s3:::/.test(bucket)) {
    found.push("is a bucket ARN, which the client cannot address");
  } else if (bucket.includes("/") && !bucket.startsWith("arn:")) {
    found.push("contains a slash, so it names a path inside a bucket");
  }
  return found;
}

export function s3Warnings(
  bucket: string,
  region: string,
  endpoint: string
): string[] {
  const warnings: string[] = [];

  if (bucket === "") {
    const stray = [
      ...(region !== "" ? ["S3_REGION"] : []),
      ...(endpoint !== "" ? ["S3_ENDPOINT"] : []),
    ];
    if (stray.length > 0) {
      warnings.push(
        `${stray.join(" and ")} ${stray.length > 1 ? "are" : "is"} set but S3_BUCKET is not, so cloud backup stays off. Set S3_BUCKET, or unset ${stray.join(" and ")}.`
      );
    }
    return warnings;
  }

  const bucketProblems = s3BucketWeaknesses(bucket);
  if (bucketProblems.length > 0) {
    warnings.push(
      `S3_BUCKET looks wrong: it ${bucketProblems.join(" and ")}. ${S3_FIX}`
    );
  }

  if (endpoint !== "") {
    let ok = false;
    try {
      const url = new URL(endpoint);
      ok =
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.hostname !== "";
    } catch {
      ok = false;
    }
    if (!ok) {
      warnings.push(
        "S3_ENDPOINT is not an absolute http(s) URL, and a bare host:port is rejected by the SDK, so cloud backup would fail at the first backup attempt. Give it as scheme, host and port, for example https://minio.example.com:9000, or unset it to use AWS."
      );
    }
  }

  if (/[^A-Za-z0-9-]/.test(region)) {
    warnings.push(
      "S3_REGION contains characters that cannot be in a region name (whitespace, a URL, a slash), and the SDK refuses it, so cloud backup would fail at the first backup attempt. Give it as a region such as eu-west-1."
    );
  }
  return warnings;
}

// storage.ts passes an explicit region, so AWS_REGION is never read.
export const S3_DEFAULT_REGION = "us-east-1";

export function awsRegionWarning(
  bucket: string,
  s3Region: string,
  awsRegion: string
): string | null {
  const aws = awsRegion.trim();
  if (bucket === "" || aws === "") {
    return null;
  }
  const used = s3Region.trim() === "" ? S3_DEFAULT_REGION : s3Region.trim();
  if (aws === used) {
    return null;
  }
  if (s3Region.trim() === "") {
    return `AWS_REGION is set, but cloud backup does not read it: with S3_REGION unset the client uses ${S3_DEFAULT_REGION}, so a bucket in any other region would most likely be refused or redirected by S3 at the first backup. Set S3_REGION to the bucket's region.`;
  }
  return "AWS_REGION is set to a different region than S3_REGION, and cloud backup does not read it: the client uses S3_REGION. If AWS_REGION is the right one, change S3_REGION to match; otherwise unset AWS_REGION.";
}

// AWS_DEFAULT_REGION is not read by the SDK for the region. Silent if
// AWS_REGION already warns.
export function awsDefaultRegionWarning(
  bucket: string,
  s3Region: string,
  awsRegion: string,
  awsDefaultRegion: string
): string | null {
  const value = awsDefaultRegion.trim();
  if (bucket === "" || value === "" || awsRegion.trim() !== "") {
    return null;
  }
  const used = s3Region.trim() === "" ? S3_DEFAULT_REGION : s3Region.trim();
  if (value === used) {
    return null;
  }
  if (s3Region.trim() === "") {
    return `AWS_DEFAULT_REGION is set, but the SDK cloud backup uses does not read it (that is the AWS CLI's name): with S3_REGION unset the client uses ${S3_DEFAULT_REGION}, so a bucket in any other region would most likely be refused or redirected by S3 at the first backup. Set S3_REGION to the bucket's region.`;
  }
  return "AWS_DEFAULT_REGION is set to a different region than S3_REGION, and cloud backup does not read it (the SDK ignores that name): the client uses S3_REGION. If AWS_DEFAULT_REGION is the right one, change S3_REGION to match; otherwise unset AWS_DEFAULT_REGION.";
}

// AWS_PROFILE makes the SDK ignore the static key pair; a missing profile means
// no credentials.
export function awsProfileWarnings(
  bucket: string,
  profile: string,
  accessKeyId: string,
  secretAccessKey: string
): string[] {
  if (bucket === "" || profile === "") {
    return [];
  }
  const warnings: string[] = [];
  const padded = profile !== profile.trim();
  const quoted = /^["'`]|["'`]$/.test(profile);
  if (padded || quoted) {
    warnings.push(
      `AWS_PROFILE has ${padded ? "whitespace around it" : "wrapping quotes"}, and the SDK uses the name exactly as written, so it names a profile that is almost certainly not in the credentials file. With AWS_PROFILE set it does not fall back to AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY, so cloud backup would find no credentials at the first backup. Fix the name, or unset AWS_PROFILE.`
    );
  }
  if (accessKeyId !== "" && secretAccessKey !== "") {
    warnings.push(
      "AWS_PROFILE is set together with AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY, and the SDK then skips the key pair and uses the profile's credentials, so the pair does nothing. If the profile is missing there are no credentials at all. The SDK warns about this only at the first backup and says a future version may prefer the pair. Unset AWS_PROFILE to use the pair, or unset the pair to use the profile."
    );
  }
  return warnings;
}

// Any value but exactly `false` disables the instance metadata lookup. Silent
// when credentials come from elsewhere.
export function awsEc2MetadataDisabledWarning(
  bucket: string,
  value: string,
  accessKeyId: string,
  secretAccessKey: string,
  profile: string,
  containerCredentialsUri: string
): string | null {
  if (bucket === "" || value === "false") {
    return null;
  }
  if (!/^\s*["'`]?\s*(false|0|no|off|n)\s*["'`]?\s*$/i.test(value)) {
    return null;
  }
  if (
    (accessKeyId !== "" && secretAccessKey !== "") ||
    profile !== "" ||
    containerCredentialsUri !== ""
  ) {
    return null;
  }
  return "AWS_EC2_METADATA_DISABLED is set to something that reads as off, but the SDK only leaves the instance metadata service on for exactly false (0, FALSE, no, off and a padded or quoted false all turn it off, checked), so the lookup is disabled. With no AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY pair here, cloud backup would find no credentials at the first backup if they are meant to come from an instance role. Unset it, or set it to exactly false.";
}

// The SDK uses AWS_CONFIG_FILE as written and silently ignores an unreadable
// file, so check it is readable.
export function isReadableFile(path: string): boolean {
  try {
    accessSync(path, constants.R_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function sharedFileWarning(
  name: string,
  holds: string,
  bucket: string,
  value: string,
  accessKeyId: string,
  secretAccessKey: string,
  profile: string,
  readable: (path: string) => boolean,
  home: () => string,
  consequence: string
): string | null {
  if (bucket === "" || value === "") {
    return null;
  }
  if (accessKeyId !== "" && secretAccessKey !== "" && profile === "") {
    return null;
  }
  const path = value.startsWith("~/") ? join(home(), value.slice(2)) : value;
  if (readable(path)) {
    return null;
  }
  const why =
    value !== value.trim()
      ? "it has whitespace around it, and the SDK uses the path exactly as written"
      : /^["'`]|["'`]$/.test(value)
        ? "it has wrapping quotes, and the SDK uses the path exactly as written"
        : /^\$|^%[^%]+%/.test(value)
          ? "it starts with a variable reference, and nothing expands it"
          : value.startsWith("~")
            ? "only a leading ~/ is expanded, so this names a path starting with a literal ~"
            : "there is no readable file at that path (missing, a directory, or not readable; a relative path is read from the server's working directory)";
  return `${name} names a file the SDK cannot read: ${why}. It treats a file it cannot read as empty, without an error, so ${holds} in it are not found${consequence}. Fix the path, or unset ${name}.`;
}

export function awsConfigFileWarning(
  bucket: string,
  value: string,
  accessKeyId: string,
  secretAccessKey: string,
  profile: string,
  readable: (path: string) => boolean = isReadableFile,
  home: () => string = homedir
): string | null {
  return sharedFileWarning(
    "AWS_CONFIG_FILE",
    "profiles and role settings",
    bucket,
    value,
    accessKeyId,
    secretAccessKey,
    profile,
    readable,
    home,
    profile !== ""
      ? ", and with AWS_PROFILE set cloud backup would find no credentials at the first backup unless that profile is in the credentials file"
      : ""
  );
}

// The same for the shared credentials file, which also holds the default
// profile's keys.
export function awsCredentialsFileWarning(
  bucket: string,
  value: string,
  accessKeyId: string,
  secretAccessKey: string,
  profile: string,
  readable: (path: string) => boolean = isReadableFile,
  home: () => string = homedir
): string | null {
  return sharedFileWarning(
    "AWS_SHARED_CREDENTIALS_FILE",
    "the profiles and keys",
    bucket,
    value,
    accessKeyId,
    secretAccessKey,
    profile,
    readable,
    home,
    ", and cloud backup would find no credentials from that file at the first backup unless they come from somewhere else (an instance role or the environment)"
  );
}

// Web identity needs both variables. An unreadable token file fails every
// backup. No `~` expansion.
export function awsWebIdentityWarnings(
  bucket: string,
  tokenFile: string,
  roleArn: string,
  accessKeyId: string,
  secretAccessKey: string,
  profile: string,
  readable: (path: string) => boolean = isReadableFile
): string[] {
  if (bucket === "" || (tokenFile === "" && roleArn === "")) {
    return [];
  }
  if (accessKeyId !== "" && secretAccessKey !== "" && profile === "") {
    return [];
  }
  const unless =
    profile === ""
      ? ""
      : " (unless the AWS_PROFILE profile exists and supplies them first)";
  if (tokenFile === "" || roleArn === "") {
    const [set, missing] =
      roleArn === ""
        ? ["AWS_WEB_IDENTITY_TOKEN_FILE", "AWS_ROLE_ARN"]
        : ["AWS_ROLE_ARN", "AWS_WEB_IDENTITY_TOKEN_FILE"];
    return [
      `${set} is set without ${missing}, and the SDK needs both: with one missing it skips the web identity role without an error (checked), so cloud backup would look for credentials elsewhere${unless} and, where access is granted through that role, find none or a different identity's. Set ${missing} as well, or unset ${set}.`,
    ];
  }
  if (readable(tokenFile)) {
    return [];
  }
  const why =
    tokenFile !== tokenFile.trim()
      ? "it has whitespace around it, and the SDK uses the path exactly as written"
      : /^["'`]|["'`]$/.test(tokenFile)
        ? "it has wrapping quotes, and the SDK uses the path exactly as written"
        : /^\$|^%[^%]+%/.test(tokenFile)
          ? "it starts with a variable reference, and nothing expands it"
          : tokenFile.startsWith("~")
            ? "a leading ~ is not expanded for this file, so this names a path starting with a literal ~"
            : "there is no readable file at that path (missing, a directory, or not readable; a relative path is read from the server's working directory)";
  return [
    `AWS_WEB_IDENTITY_TOKEN_FILE names a file the SDK cannot read: ${why}. With AWS_ROLE_ARN set it reads the file when it resolves credentials, and a read error stops it there instead of trying another source (checked), so every backup would fail with a file error${unless}. Fix the path, or unset both variables.`,
  ];
}

// ECS/EKS credential addresses: the relative one wins; a full one must parse
// and be https or an allowed host; the token file is read as written.
export function containerHostAccepted(url: URL): boolean {
  if (url.protocol === "https:") {
    return true;
  }
  const host = url.hostname;
  if (
    host === "169.254.170.2" ||
    host === "169.254.170.23" ||
    host === "[fd00:ec2::23]"
  ) {
    return true;
  }
  if (host.includes("[")) {
    return (
      host === "[::1]" || host === "[0000:0000:0000:0000:0000:0000:0000:0001]"
    );
  }
  if (host === "localhost") {
    return true;
  }
  const parts = host.split(".");
  const inRange = (part: string) => {
    const n = parseInt(part, 10);
    return 0 <= n && n <= 255;
  };
  // `new URL` already range-checks the other octets.
  return parts[0] === "127" && inRange(parts[3]) && parts.length === 4;
}

export function awsContainerCredentialsWarnings(
  bucket: string,
  relativeUri: string,
  fullUri: string,
  tokenFile: string,
  accessKeyId: string,
  secretAccessKey: string,
  profile: string,
  webIdentityPair: boolean,
  readable: (path: string) => boolean = isReadableFile
): string[] {
  if (bucket === "" || (relativeUri === "" && fullUri === "")) {
    return [];
  }
  if (accessKeyId !== "" && secretAccessKey !== "" && profile === "") {
    return [];
  }
  const unless =
    profile !== "" || webIdentityPair
      ? " (unless an earlier source, a profile or a web identity role, supplies credentials first)"
      : "";
  const warnings: string[] = [];
  if (relativeUri !== "" && fullUri !== "") {
    warnings.push(
      "AWS_CONTAINER_CREDENTIALS_FULL_URI is set alongside AWS_CONTAINER_CREDENTIALS_RELATIVE_URI, and the SDK uses the relative one and ignores the full one (checked), so the full address is never asked. Unset the one you do not mean."
    );
  } else if (fullUri !== "") {
    let url: URL | null = null;
    try {
      url = new URL(fullUri);
    } catch {
      url = null;
    }
    if (url === null) {
      warnings.push(
        `AWS_CONTAINER_CREDENTIALS_FULL_URI is not an address the SDK can parse (no scheme, wrapping quotes, or a leading //), and it throws on it (checked: Invalid URL), which ends the credential chain, so every backup would fail${unless}. Give it as a full URL such as https://host/path, or unset it.`
      );
    } else if (!containerHostAccepted(url)) {
      warnings.push(
        `AWS_CONTAINER_CREDENTIALS_FULL_URI is refused by the SDK: it accepts only https, a loopback host (localhost, 127.0.0.0/8, [::1]), the ECS host 169.254.170.2 or the EKS host 169.254.170.23 / [fd00:ec2::23] (checked), and makes no request to any other, so no credentials would be found from it${unless}. Use an https address, or unset it.`
      );
    }
  }
  if (tokenFile !== "" && !readable(tokenFile)) {
    warnings.push(
      `AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE names a file the SDK cannot read: it is read exactly as written on every credentials request (no trimming, no ~ expansion; a relative path is read from the server's working directory), and a read error ends the credential chain (checked: ENOENT), so every backup would fail${unless}. Fix the path, or unset it.`
    );
  }
  return warnings;
}

// An invalid AWS_DEFAULTS_MODE (even empty) crashes the process when the S3
// client is built, so keep unset distinct from "".
export const AWS_DEFAULTS_MODES = [
  "auto",
  "standard",
  "in-region",
  "cross-region",
  "mobile",
  "legacy",
];

export function awsDefaultsModeWarning(
  bucket: string,
  value: string | undefined
): string | null {
  if (bucket === "" || value === undefined) {
    return null;
  }
  if (AWS_DEFAULTS_MODES.includes(value.toLowerCase())) {
    return null;
  }
  const empty =
    value === ""
      ? " An empty value counts as invalid here, unlike most settings: remove the line instead of leaving it blank."
      : "";
  return `AWS_DEFAULTS_MODE is set to something the SDK does not accept (it takes auto, standard, in-region, cross-region, mobile or legacy, in any case, with nothing padded or quoted), and it throws where nothing can catch it: the whole server process exits (checked: exit code 1) the first time cloud backup builds its S3 client, and again after every restart.${empty} Fix the value, or unset AWS_DEFAULTS_MODE.`;
}

// Only NODE_TLS_REJECT_UNAUTHORIZED=0 disables verification. A bad
// NODE_EXTRA_CA_CERTS file is ignored silently; AWS_CA_BUNDLE is not read.
export function hasPemCertificate(path: string): boolean {
  try {
    return /-----BEGIN (TRUSTED )?CERTIFICATE-----/.test(
      readFileSync(path, "utf8")
    );
  } catch {
    return false;
  }
}

export function outboundTlsWarnings(
  production: boolean,
  rejectUnauthorized: string,
  extraCaCerts: string,
  awsCaBundle: string,
  bucket: string,
  readable: (path: string) => boolean = isReadableFile,
  hasCertificate: (path: string) => boolean = hasPemCertificate
): string[] {
  const warnings: string[] = [];
  if (production && rejectUnauthorized === "0") {
    warnings.push(
      "NODE_TLS_REJECT_UNAUTHORIZED is 0, which turns certificate checking off for every outbound HTTPS request this server makes (checked: fetch, https and the S3 client all accept a self-signed certificate), so the AI provider key, the email API key, the Google sign-in exchange, reCAPTCHA and the S3 backups can be read or altered by anyone on the network path. Remove it. To reach a server with a private CA, point NODE_EXTRA_CA_CERTS at the CA's certificate file instead."
    );
  } else if (
    production &&
    /^\s*["'`]?\s*(0+|false|no|off|n|f)\s*["'`]?\s*$/i.test(rejectUnauthorized)
  ) {
    warnings.push(
      "NODE_TLS_REJECT_UNAUTHORIZED is set to something that looks like off but is not exactly 0, and Node only turns certificate checking off for exactly 0 (checked: false, 00, a padded or a quoted 0 all still refuse a self-signed certificate), so checking stays on and a server with a private CA is still refused. To trust a private CA, point NODE_EXTRA_CA_CERTS at its certificate file; otherwise unset the variable."
    );
  }
  if (extraCaCerts !== "") {
    if (!readable(extraCaCerts)) {
      warnings.push(
        "NODE_EXTRA_CA_CERTS names a file Node cannot read (it is used exactly as written, and a relative path is read from the server's working directory), and Node ignores it without a word at startup (checked), so the private CA it was meant to add is not trusted. Fix the path, or unset it."
      );
    } else if (!hasCertificate(extraCaCerts)) {
      warnings.push(
        "NODE_EXTRA_CA_CERTS names a file with no PEM certificate in it, and Node ignores it without a word at startup (checked), so the private CA it was meant to add is not trusted. Point it at the CA's certificate file (the one with -----BEGIN CERTIFICATE-----), or unset it."
      );
    }
  } else if (awsCaBundle !== "" && bucket !== "") {
    warnings.push(
      "AWS_CA_BUNDLE is set, but it is the AWS CLI's name and the SDK cloud backup uses never reads it (checked: a store with a private CA is still refused with it set, and accepted with NODE_EXTRA_CA_CERTS pointing at the same file). Set NODE_EXTRA_CA_CERTS to the certificate file instead, or unset AWS_CA_BUNDLE."
    );
  }
  return warnings;
}

// The SDK silently ignores checksum settings other than WHEN_SUPPORTED or
// WHEN_REQUIRED.
export function awsChecksumWarnings(
  bucket: string,
  requestCalculation: string,
  responseValidation: string
): string[] {
  if (bucket === "") {
    return [];
  }
  const accepted = (value: string) =>
    ["WHEN_SUPPORTED", "WHEN_REQUIRED"].includes(value.toUpperCase());
  const warnings: string[] = [];
  if (requestCalculation !== "" && !accepted(requestCalculation)) {
    warnings.push(
      "AWS_REQUEST_CHECKSUM_CALCULATION is set to something the SDK does not accept (it takes WHEN_SUPPORTED or WHEN_REQUIRED, in any case, with nothing padded or quoted), and it ignores that without an error, so the default WHEN_SUPPORTED applies and uploads still carry a CRC32 checksum header (checked). Some S3-compatible stores refuse that header, which would fail every backup at the first upload. To turn it off, set the variable to WHEN_REQUIRED; otherwise unset it."
    );
  }
  if (responseValidation !== "" && !accepted(responseValidation)) {
    warnings.push(
      "AWS_RESPONSE_CHECKSUM_VALIDATION is set to something the SDK does not accept (it takes WHEN_SUPPORTED or WHEN_REQUIRED, in any case, with nothing padded or quoted), and it ignores that without an error, so the default WHEN_SUPPORTED applies and downloads still ask the store for a checksum (checked). To turn it off, set the variable to WHEN_REQUIRED; otherwise unset it."
    );
  }
  return warnings;
}

// The SDK parses AWS_MAX_ATTEMPTS with parseInt and accepts only lower-case
// `adaptive`.
export function awsRetryWarnings(
  bucket: string,
  maxAttempts: string,
  retryMode: string
): string[] {
  if (bucket === "") {
    return [];
  }
  const warnings: string[] = [];
  if (maxAttempts !== "") {
    const parsed = parseInt(maxAttempts);
    if (Number.isNaN(parsed)) {
      warnings.push(
        "AWS_MAX_ATTEMPTS is not a number, and the SDK ignores that without an error, so backups use max_attempts from the shared config file if it has one, otherwise the default of 3 attempts (checked). Set it to a whole number, or unset it."
      );
    } else if (parsed < 0) {
      warnings.push(
        "AWS_MAX_ATTEMPTS is negative, which the SDK does not read as unlimited: every request gets one attempt and is never retried (checked), so one throttled or dropped request fails the backup. Set it to a positive whole number, or unset it for the default of 3."
      );
    } else if (!/^\s*\+?\d+\s*$/.test(maxAttempts)) {
      warnings.push(
        "AWS_MAX_ATTEMPTS has more in it than a whole number, and the SDK reads only the digits at the start of it (checked: 1e1 is 1 attempt, not 10, and 2.9 is 2). Write the whole number on its own."
      );
    }
  }
  if (
    retryMode !== "" &&
    retryMode !== "standard" &&
    retryMode !== "adaptive"
  ) {
    warnings.push(
      "AWS_RETRY_MODE is set to something the SDK does not recognise (it compares exactly, in lower case, and takes standard or adaptive), and it falls back to the standard strategy without an error (checked), so the mode you meant is not in use. ADAPTIVE and legacy are among the values that do this."
    );
  }
  return warnings;
}

// AWS_ENDPOINT_URL* redirect backups unless S3_ENDPOINT is set, without
// path-style addressing.
export function awsEndpointUrlWarnings(
  bucket: string,
  s3Endpoint: string,
  endpointUrl: string,
  endpointUrlS3: string,
  ignore: string
): string[] {
  if (bucket === "") {
    return [];
  }
  const name =
    endpointUrlS3.trim() !== ""
      ? "AWS_ENDPOINT_URL_S3"
      : endpointUrl.trim() !== ""
        ? "AWS_ENDPOINT_URL"
        : null;
  if (name === null || ignore === "true") {
    return [];
  }
  if (s3Endpoint !== "") {
    return [
      `${name} is set, but so is S3_ENDPOINT, and the client is given S3_ENDPOINT explicitly, which wins (checked), so ${name} does nothing. Unset ${name}, or unset S3_ENDPOINT if ${name} is the address you mean.`,
    ];
  }
  const warnings: string[] = [];
  if (ignore !== "") {
    warnings.push(
      "AWS_IGNORE_CONFIGURED_ENDPOINT_URLS is set to something other than exactly true, and the SDK only honours true (TRUE, 1 and yes do nothing, checked), so the endpoint variables are still followed."
    );
  }
  let url: URL | null = null;
  try {
    url = new URL(
      (name === "AWS_ENDPOINT_URL_S3" ? endpointUrlS3 : endpointUrl).trim()
    );
  } catch {
    url = null;
  }
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) {
    warnings.push(
      `${name} is not an absolute http(s) URL (a bare host:port, wrapping quotes and ftp: are all refused, checked), so cloud backup would fail at the first backup attempt. Give it as scheme, host and port, for example https://minio.example.com:9000, or unset it to use AWS.`
    );
  } else if (!url.hostname.endsWith(".amazonaws.com")) {
    warnings.push(
      `${name} is set and S3_ENDPOINT is not, so cloud backup is sent to that address instead of AWS (checked), with the bucket name in the hostname because path-style addressing is only turned on by S3_ENDPOINT. A store that serves everything from one host, such as MinIO, usually cannot be reached that way. Set S3_ENDPOINT to the same address, which the app reads, and unset ${name}.`
    );
  }
  return warnings;
}

// Only exactly `true` enables FIPS, which rejects custom endpoints and China
// regions.
export function awsFipsEndpointWarnings(
  bucket: string,
  s3Region: string,
  s3Endpoint: string,
  fips: string,
  endpointUrl: string,
  endpointUrlS3: string,
  ignoreEndpointUrls: string
): string[] {
  if (bucket === "" || fips === "" || fips === "false") {
    return [];
  }
  if (fips !== "true") {
    return [
      "AWS_USE_FIPS_ENDPOINT is set to something other than exactly true or false, and the SDK only turns FIPS on for the exact lower-case true (TRUE, 1 and yes do nothing, checked), so cloud backup goes to the ordinary endpoint. Set it to true, or unset it.",
    ];
  }
  const endpoint =
    s3Endpoint !== "" ||
    (ignoreEndpointUrls !== "true" &&
      (endpointUrl.trim() !== "" || endpointUrlS3.trim() !== ""));
  if (endpoint) {
    return [
      "AWS_USE_FIPS_ENDPOINT is true and a custom endpoint is configured (S3_ENDPOINT, AWS_ENDPOINT_URL or AWS_ENDPOINT_URL_S3), and the SDK refuses to combine the two (checked), so cloud backup would fail at the first backup attempt. Unset one of them: FIPS is for AWS's own endpoints, a custom endpoint is for another store.",
    ];
  }
  if (s3Region.trim().startsWith("cn-")) {
    return [
      "AWS_USE_FIPS_ENDPOINT is true and the bucket's region is in China, which has no FIPS endpoints (checked), so cloud backup would fail at the first backup attempt. Unset AWS_USE_FIPS_ENDPOINT.",
    ];
  }
  return [];
}

// Only exactly `true` enables dual-stack, which rejects custom endpoints.
export function awsDualstackEndpointWarnings(
  bucket: string,
  s3Endpoint: string,
  dualstack: string,
  endpointUrl: string,
  endpointUrlS3: string,
  ignoreEndpointUrls: string
): string[] {
  if (bucket === "" || dualstack === "" || dualstack === "false") {
    return [];
  }
  if (dualstack !== "true") {
    return [
      "AWS_USE_DUALSTACK_ENDPOINT is set to something other than exactly true or false, and the SDK only turns dual-stack on for the exact lower-case true (TRUE, 1 and yes do nothing, checked), so cloud backup goes to the ordinary endpoint. Set it to true, or unset it.",
    ];
  }
  const customEndpoint =
    s3Endpoint !== "" ||
    (ignoreEndpointUrls !== "true" &&
      (endpointUrl.trim() !== "" || endpointUrlS3.trim() !== ""));
  if (customEndpoint) {
    return [
      "AWS_USE_DUALSTACK_ENDPOINT is true and a custom endpoint is configured (S3_ENDPOINT, AWS_ENDPOINT_URL or AWS_ENDPOINT_URL_S3), and the SDK refuses to combine the two (checked), so cloud backup would fail at the first backup attempt. Unset one of them: dual-stack is for AWS's own endpoints, a custom endpoint is for another store.",
    ];
  }
  return [];
}

// The v3 SDK ignores AWS_S3_US_EAST_1_REGIONAL_ENDPOINT.
export function awsS3UsEast1RegionalEndpointWarning(
  bucket: string,
  value: string
): string | null {
  if (bucket === "" || value === "") {
    return null;
  }
  if (value.trim().toLowerCase() === "legacy") {
    return "AWS_S3_US_EAST_1_REGIONAL_ENDPOINT is set to legacy, which in the old SDK meant the global s3.amazonaws.com address, but the SDK this server uses does not read it (checked): backups go to the regional address (s3.us-east-1.amazonaws.com for the default region) either way. If a firewall or proxy only allows s3.amazonaws.com, the first backup would most likely be refused there; allow the regional host. Unset the variable.";
  }
  return "AWS_S3_US_EAST_1_REGIONAL_ENDPOINT is set, but the SDK this server uses does not read it (checked), so it does nothing: us-east-1 always gets the regional address. Unset it.";
}

// S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are never read; the SDK wants the
// AWS_ names.
export function s3IgnoredCredentialWarnings(
  accessKeyId: string,
  secretAccessKey: string
): string[] {
  const ignored = [
    ...(accessKeyId !== "" ? ["S3_ACCESS_KEY_ID"] : []),
    ...(secretAccessKey !== "" ? ["S3_SECRET_ACCESS_KEY"] : []),
  ];
  if (ignored.length === 0) {
    return [];
  }
  return [
    `${ignored.join(" and ")} ${ignored.length > 1 ? "are" : "is"} set, but nothing reads ${ignored.length > 1 ? "them" : "it"}: the S3 client takes credentials from AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY (or a profile or role), so cloud backup would fail at the first backup attempt. Rename ${ignored.length > 1 ? "them" : "it"} to the AWS_ name${ignored.length > 1 ? "s" : ""}.`,
  ];
}

// Judged as the base that forgeUrl appends to. Never echoed.
export function forgeApiUrlWarning(url: string): string | null {
  const value = url.trim();
  if (value === "") {
    return null;
  }
  let parsed: URL | null = null;
  try {
    parsed = new URL(value);
  } catch {
    parsed = null;
  }
  if (
    parsed === null ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:")
  ) {
    const quoted = /^["'`]|["'`]$/.test(value);
    return `BUILT_IN_FORGE_API_URL is not an absolute http(s) URL${quoted ? " (it begins or ends with a quote, usually pasted in by mistake)" : ""}, so every assistant, chat, voice and drafting request fails to start. Give it as scheme and host, for example https://api.example.com, or unset it to use the built-in provider.`;
  }
  const found: string[] = [];
  if (parsed.username !== "" || parsed.password !== "") {
    found.push(
      "contains a username or password, which fetch refuses, so every request fails (put the key in BUILT_IN_FORGE_API_KEY, which is sent as a Bearer token)"
    );
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    found.push(
      "has a query or fragment, which swallows the path the server appends, so requests would go to the root of the host"
    );
  }
  if (/\/v1$/.test(parsed.pathname.replace(/\/+$/, ""))) {
    found.push(
      "already ends in /v1, but the server appends v1/chat/completions itself, so requests would go to /v1/v1/chat/completions"
    );
  }
  const loopback =
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) ||
    parsed.hostname.endsWith(".localhost");
  if (parsed.protocol === "http:" && !loopback) {
    found.push(
      "uses http://, so BUILT_IN_FORGE_API_KEY travels in clear text in the Authorization header of every request"
    );
  }
  return found.length > 0
    ? `BUILT_IN_FORGE_API_URL looks wrong: it ${found.join(" and ")}. Give it as the provider's base address, for example https://api.example.com, with no credentials, query or version path.`
    : null;
}

// OWNER_OPEN_ID is matched exactly, so flag values no sign-in method could
// produce. Never echoed.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function ownerOpenIdWarnings(
  openId: string,
  hasDatabase: boolean
): string[] {
  if (openId === "") {
    return [];
  }
  const found: string[] = [];
  if (/\s/.test(openId)) {
    found.push(
      "contains whitespace (a trailing newline from a secrets file counts), and the match is exact"
    );
  }
  const value = openId.trim();
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push("is wrapped in quotes, which are not part of any openId");
  }
  if (openId.length > 64) {
    found.push(
      "is longer than 64 characters, which is all the openId column holds, so no account can have it"
    );
  }
  if (value.startsWith("email:")) {
    const id = value.slice("email:".length);
    if (!UUID_PATTERN.test(id)) {
      found.push(
        UUID_PATTERN.test(id.toLowerCase())
          ? "has uppercase letters after email:, but the ids are generated in lowercase"
          : "starts with email: but is not followed by the UUID the server generates for an email account (an address after email: never matches)"
      );
    }
  } else if (value.includes("@")) {
    found.push(
      value.startsWith("google:")
        ? "has an @ after google:, but a Google openId is google: followed by Google's account id, not the address"
        : "looks like an email address, but an email account's openId is email: followed by a generated UUID, never the address (a guess, since a portal id's format is the portal's)"
    );
  }

  const warnings: string[] = [];
  if (found.length > 0) {
    warnings.push(
      `OWNER_OPEN_ID looks wrong: it ${found.join(" and ")}, so it would match no account and nobody would be made an admin. Give the account's openId from the users table, exactly as stored, for example email:<uuid> or google:<id>.`
    );
  }
  if (!hasDatabase) {
    warnings.push(
      "OWNER_OPEN_ID is set but DATABASE_URL is not, so nobody can sign in and the owner role is never granted. Set DATABASE_URL, or unset OWNER_OPEN_ID."
    );
  }
  return warnings;
}

// The key is sent as a Bearer header; flag values that would break or mangle
// it. Never echoed.
export function forgeApiKeyWarning(key: string): string | null {
  if (key === "") {
    return null;
  }
  const sent = key.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, "");
  if (sent === "") {
    return "BUILT_IN_FORGE_API_KEY is only whitespace, which the server counts as set, so the AI features are on and every request is sent with an empty token and would most likely be rejected. Set the key, or unset it to switch AI off.";
  }
  const found: string[] = [];
  if (/[\u0000\r\n]/.test(sent) || /[^\u0000-\u00ff]/.test(sent)) {
    found.push(
      "contains a newline, a NUL or a character outside Latin-1 (often a curly quote from a paste), which cannot be sent in a header, so every assistant, chat, voice and drafting request fails before it leaves the server"
    );
  }
  if (/^["'`]/.test(sent) || /["'`]$/.test(sent)) {
    found.push(
      "is wrapped in quotes, which the provider would take as part of the key"
    );
  }
  if (/^bearer\s/i.test(sent)) {
    found.push(
      "starts with `Bearer `, which the server already adds, so it would be sent twice"
    );
  }
  if (PLACEHOLDER_KEYS.includes(sent.toLowerCase().replace(/[\s._-]/g, ""))) {
    found.push("is a placeholder name, not a key");
  }
  return found.length > 0
    ? `BUILT_IN_FORGE_API_KEY looks wrong: it ${found.join(" and ")}. Paste the key exactly as the provider shows it, with no quotes and no prefix. The AI features stay on, so requests would fail.`
    : null;
}

// The SDK uses AWS keys exactly as written, and half a pair is ignored. Never
// echoed.
export function awsAccessKeyIdWeaknesses(accessKeyId: string): string[] {
  const found: string[] = [];
  if (/\s/.test(accessKeyId)) {
    found.push(
      "contains whitespace (a trailing newline from a secrets file counts), which the SDK signs into the request as written"
    );
  }
  const value = accessKeyId.trim();
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push(
      "is wrapped in quotes, which the SDK would send as part of the key"
    );
  }
  return found;
}

// A mangled secret gives SignatureDoesNotMatch.
export function awsSecretAccessKeyWeaknesses(
  secretAccessKey: string
): string[] {
  const found: string[] = [];
  if (/\s/.test(secretAccessKey)) {
    found.push(
      "contains whitespace (a trailing newline from a secrets file counts), which the SDK signs with as written"
    );
  }
  const value = secretAccessKey.trim();
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push(
      "is wrapped in quotes, which the SDK would sign with as part of the key"
    );
  }
  return found;
}

// The session token is read only with a full pair; ASIA key ids need one.
export function awsSessionTokenWeaknesses(sessionToken: string): string[] {
  const found: string[] = [];
  if (/\s/.test(sessionToken)) {
    found.push(
      "contains whitespace (a trailing newline from a secrets file counts), which is sent in a request header as written, and Node refuses a newline there"
    );
  }
  const value = sessionToken.trim();
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push(
      "is wrapped in quotes, which the SDK would send as part of the token"
    );
  }
  return found;
}

export function awsCredentialWarnings(
  bucket: string,
  accessKeyId: string,
  secretAccessKey: string,
  sessionToken = ""
): string[] {
  if (bucket === "") {
    return [];
  }
  const warnings: string[] = [];
  const problems = awsAccessKeyIdWeaknesses(accessKeyId);
  if (problems.length > 0) {
    warnings.push(
      `AWS_ACCESS_KEY_ID looks wrong: it ${problems.join(" and ")}, so cloud backup would fail at the first backup attempt. Give the key id alone, with no quotes or whitespace.`
    );
  }
  const secretProblems = awsSecretAccessKeyWeaknesses(secretAccessKey);
  if (secretProblems.length > 0) {
    warnings.push(
      `AWS_SECRET_ACCESS_KEY looks wrong: it ${secretProblems.join(" and ")}, so every backup request would be signed wrongly and the store would reject it. Give the secret alone, with no quotes or whitespace.`
    );
  }
  const tokenProblems = awsSessionTokenWeaknesses(sessionToken);
  if (tokenProblems.length > 0) {
    warnings.push(
      `AWS_SESSION_TOKEN looks wrong: it ${tokenProblems.join(" and ")}, so cloud backup would fail at the first backup attempt. Give the token alone, with no quotes or whitespace.`
    );
  }
  if (sessionToken !== "" && accessKeyId === "" && secretAccessKey === "") {
    warnings.push(
      "AWS_SESSION_TOKEN is set but neither AWS_ACCESS_KEY_ID nor AWS_SECRET_ACCESS_KEY is. The SDK reads a token only together with a complete pair, so it is ignored. Set the pair, or unset AWS_SESSION_TOKEN."
    );
  }
  if (sessionToken === "" && accessKeyId.trim().startsWith("ASIA")) {
    warnings.push(
      "AWS_ACCESS_KEY_ID begins with ASIA, which AWS uses for temporary credentials, and those are refused without their AWS_SESSION_TOKEN, so cloud backup would fail at the first backup attempt unless the token is supplied. Set AWS_SESSION_TOKEN, or use a long-lived key."
    );
  }
  if ((accessKeyId !== "") !== (secretAccessKey !== "")) {
    const [set, missing] =
      accessKeyId !== ""
        ? ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]
        : ["AWS_SECRET_ACCESS_KEY", "AWS_ACCESS_KEY_ID"];
    warnings.push(
      `${set} is set but ${missing} is not. The SDK ignores half a pair and falls back to a profile or role, so unless one supplies credentials, cloud backup would fail at the first backup attempt. Set both, or unset ${set}.`
    );
  }
  return warnings;
}

// Flag pasted-looking model names, and a non-default provider with no model
// set.
const PLACEHOLDER_MODELS = [
  "changeme",
  "placeholder",
  "modelname",
  "yourmodel",
  "model",
  "replaceme",
  "undefined",
  "null",
];

// What a pasted model id does not have, shared by both model settings.
function modelIdProblems(value: string): string[] {
  const found: string[] = [];
  if (/\s/.test(value)) {
    found.push("contains whitespace, which no model id has");
  }
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push("is wrapped in quotes, which are not part of any model id");
  }
  if (value.includes("://")) {
    found.push("looks like a URL, not a model id");
  }
  if (/[<>]/.test(value)) {
    found.push("has angle brackets, so it looks like a template left unfilled");
  }
  if (
    PLACEHOLDER_MODELS.includes(value.toLowerCase().replace(/[\s._-]/g, ""))
  ) {
    found.push("is a placeholder name, not a model");
  }
  return found;
}

// A VITE_ variable named like a secret would reach the client if read. Names
// only.
const CREDENTIAL_SEGMENTS = new Set([
  "KEY",
  "KEYS",
  "APIKEY",
  "SECRET",
  "SECRETS",
  "TOKEN",
  "TOKENS",
  "PASSWORD",
  "PASSWD",
  "CREDENTIAL",
  "CREDENTIALS",
]);
// Public key names are removed before judging.
const PUBLIC_KEY_NAME = /(?:^|_)(?:SITE|PUBLIC|PUBLISHABLE)_KEY(?=$|_)/g;
const MAX_NAMED = 5;

export function viteCredentialNames(names: string[]): string[] {
  return names
    .filter(name =>
      name
        .toUpperCase()
        .replace(PUBLIC_KEY_NAME, "")
        .split("_")
        .some(part => CREDENTIAL_SEGMENTS.has(part))
    )
    .sort();
}

export function viteCredentialWarning(names: string[]): string | null {
  const found = viteCredentialNames(names);
  if (found.length === 0) {
    return null;
  }
  const shown = found.slice(0, MAX_NAMED).join(", ");
  const listed =
    found.length > MAX_NAMED
      ? `${shown} and ${found.length - MAX_NAMED} more`
      : shown;
  return `${found.length === 1 ? "A VITE_-prefixed variable looks" : "VITE_-prefixed variables look"} like a credential: ${listed}. Vite compiles any VITE_ variable the client reads into the bundle, where anyone who loads the page can read it. Nothing in this client reads ${found.length === 1 ? "it" : "them"} today, so ${found.length === 1 ? "it is" : "they are"} not in the build, but the first read would publish ${found.length === 1 ? "it" : "them"}. Provider keys belong on the server (BUILT_IN_FORGE_API_KEY); remove ${found.length === 1 ? "it" : "them"} from the environment, and rotate ${found.length === 1 ? "it" : "them"} if a build ever read ${found.length === 1 ? "it" : "them"}. A public key such as a site key is a guess this check cannot tell apart, so it is exempt only when named SITE_KEY, PUBLIC_KEY or PUBLISHABLE_KEY.`;
}

export function forgeModelWarnings(model: string, apiUrl: string): string[] {
  const value = model.trim();
  const warnings: string[] = [];

  if (value !== "") {
    const found = modelIdProblems(value);
    if (found.length > 0) {
      warnings.push(
        `BUILT_IN_FORGE_MODEL looks wrong: it ${found.join(" and ")}, so the provider would most likely reject every assistant, chat and drafting request as an unknown model. Give it as the provider names it, for example ${DEFAULT_CHAT_MODEL}, or unset it to use the default.`
      );
    }
    return warnings;
  }

  const urlValue = apiUrl.trim();
  if (urlValue !== "") {
    let host: string | null = null;
    try {
      host = new URL(urlValue).host;
    } catch {
      host = null;
    }
    const defaultHost = new URL(DEFAULT_FORGE_API_URL).host;
    if (host !== null && host !== defaultHost) {
      warnings.push(
        `BUILT_IN_FORGE_API_URL points away from the built-in provider but BUILT_IN_FORGE_MODEL is not set, so every request asks that provider for ${DEFAULT_CHAT_MODEL}, which it may not offer. Set BUILT_IN_FORGE_MODEL (and BUILT_IN_FORGE_TRANSCRIPTION_MODEL for voice) to models that provider has.`
      );
    }
  }
  return warnings;
}

// The same checks for the transcription model.
export function forgeTranscriptionModelWarnings(model: string): string[] {
  const found = modelIdProblems(model.trim());
  if (found.length === 0) {
    return [];
  }
  return [
    `BUILT_IN_FORGE_TRANSCRIPTION_MODEL looks wrong: it ${found.join(" and ")}, so the provider would most likely reject every voice transcription as an unknown model. Give it as the provider names it, for example ${DEFAULT_TRANSCRIPTION_MODEL}, or unset it to use the default.`,
  ];
}

// Email misconfiguration is otherwise invisible: sends are not awaited. No
// values echoed.
const EMAIL_VARIABLES = ["EMAIL_API_URL", "EMAIL_API_KEY", "EMAIL_FROM"];

// Flag key characters fetch refuses, and likely paste mistakes.
const PLACEHOLDER_KEYS = [
  "changeme",
  "placeholder",
  "yourapikey",
  "yourkey",
  "apikey",
  "replaceme",
  "undefined",
  "null",
];

export function emailKeyWeaknesses(key: string): string[] {
  const found: string[] = [];
  const sent = key.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, "");
  if (/[\u0000\r\n]/.test(sent) || /[^\u0000-\u00ff]/.test(sent)) {
    found.push(
      "contains a newline, a NUL or a character outside Latin-1 (often a curly quote from a paste), which cannot be sent in a header, so every send fails before it leaves the server"
    );
  }
  if (/^["'`]/.test(sent) || /["'`]$/.test(sent)) {
    found.push(
      "is wrapped in quotes, which the provider would take as part of the key"
    );
  }
  if (/^bearer\s/i.test(sent)) {
    found.push(
      "starts with `Bearer `, which the server already adds, so it would be sent twice"
    );
  }
  if (PLACEHOLDER_KEYS.includes(sent.toLowerCase().replace(/[\s._-]/g, ""))) {
    found.push("is a placeholder name, not a key");
  }
  return found;
}

// EMAIL_FROM goes out as written, so require one mailbox: `address` or `Name
// <address>`.
const PLACEHOLDER_SENDER_DOMAINS = [
  "example.com",
  "example.org",
  "example.net",
  "domain.com",
  "yourdomain.com",
  "your-domain.com",
  "mydomain.com",
];
const RESERVED_SENDER_SUFFIXES = [
  ".example",
  ".test",
  ".invalid",
  ".localhost",
];

// The client ID must match the token audience exactly. Check the suffix and
// swapped values.
const GOOGLE_ID_SUFFIX = ".apps.googleusercontent.com";

export function googleClientIdWeaknesses(id: string): string[] {
  const found: string[] = [];
  if (/\s/.test(id)) {
    found.push(
      "contains whitespace (a trailing newline from a secrets file counts), and the ID token's audience is compared with it exactly, so sign-in would fail"
    );
  }
  const value = id.trim();
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push(
      "is wrapped in quotes, which Google would see as part of the ID"
    );
  }
  if (/^GOCSPX-/.test(value)) {
    found.push("looks like a client secret (GOCSPX-), not a client ID");
  } else if (!value.toLowerCase().endsWith(GOOGLE_ID_SUFFIX)) {
    found.push(
      `does not end in ${GOOGLE_ID_SUFFIX}, which every web client ID does`
    );
  }
  return found;
}

// A wrong secret fails only after consent, so check for mangled pastes. Older
// secrets have no prefix.
const PLACEHOLDER_GOOGLE_SECRETS = [
  "changeme",
  "placeholder",
  "yourclientsecret",
  "clientsecret",
  "yoursecret",
  "replaceme",
  "undefined",
  "null",
];

// Google's public test secret, built from pieces so no key-shaped literal is
// committed. reCAPTCHA with one key is silently off, and a wrong secret refuses
// every sign-in.
const GOOGLE_TEST_RECAPTCHA_SECRET = [
  "6LeIxAcT",
  "AAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe",
].join("");

const PLACEHOLDER_RECAPTCHA_KEYS = [
  "changeme",
  "placeholder",
  "yoursecretkey",
  "yoursecret",
  "secretkey",
  "replaceme",
  "undefined",
  "null",
];

export function recaptchaSecretWeaknesses(
  secret: string,
  siteKey: string
): string[] {
  const found: string[] = [];
  if (/\s/.test(secret)) {
    found.push(
      "contains whitespace (a trailing newline from a secrets file counts), which is sent to Google as written and would most likely be rejected"
    );
  }
  const value = secret.trim();
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push(
      "is wrapped in quotes, which Google would see as part of the key"
    );
  }
  if (found.length === 0 && /[^A-Za-z0-9_-]/.test(secret)) {
    found.push(
      "contains characters a reCAPTCHA key does not have (they are letters, digits, - and _)"
    );
  }
  if (siteKey !== "" && value === siteKey.trim()) {
    found.push(
      "is the same value as RECAPTCHA_SITE_KEY, but the secret is a different key"
    );
  }
  if (
    PLACEHOLDER_RECAPTCHA_KEYS.includes(
      value.toLowerCase().replace(/[\s._-]/g, "")
    )
  ) {
    found.push("is a placeholder name, not a key");
  }
  return found;
}

// A bad site key breaks the widget and so email sign-in.
const GOOGLE_TEST_RECAPTCHA_SITE_KEY = [
  "6LeIxAcT",
  "AAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI",
].join("");

const PLACEHOLDER_RECAPTCHA_SITE_KEYS = [
  "changeme",
  "placeholder",
  "yoursitekey",
  "sitekey",
  "yourkey",
  "replaceme",
  "undefined",
  "null",
];

export function recaptchaSiteKeyWeaknesses(siteKey: string): string[] {
  const found: string[] = [];
  if (/\s/.test(siteKey)) {
    found.push(
      "contains whitespace (a trailing newline from a secrets file counts), and the browser is given it as written, so Google's widget would most likely refuse to start"
    );
  }
  const value = siteKey.trim();
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push(
      "is wrapped in quotes, which Google would see as part of the key"
    );
  }
  if (found.length === 0 && /[^A-Za-z0-9_-]/.test(siteKey)) {
    found.push(
      "contains characters a reCAPTCHA key does not have (they are letters, digits, - and _)"
    );
  }
  if (
    PLACEHOLDER_RECAPTCHA_SITE_KEYS.includes(
      value.toLowerCase().replace(/[\s._-]/g, "")
    )
  ) {
    found.push("is a placeholder name, not a key");
  }
  return found;
}

export function recaptchaWarnings(siteKey: string, secret: string): string[] {
  if (siteKey === "" && secret === "") {
    return [];
  }
  const warnings: string[] = [];

  if (siteKey === "" || secret === "") {
    const set = siteKey === "" ? "RECAPTCHA_SECRET_KEY" : "RECAPTCHA_SITE_KEY";
    const missing =
      siteKey === "" ? "RECAPTCHA_SITE_KEY" : "RECAPTCHA_SECRET_KEY";
    warnings.push(
      `${set} is set but ${missing} is not, so reCAPTCHA is off: email sign-in, registration and password reset get no robot check at all. It needs both keys.`
    );
  }

  // Skipped when it is the same value as the secret: that mistake is reported
  // once, against the secret.
  if (siteKey !== "" && siteKey.trim() !== secret.trim()) {
    if (siteKey.trim() === GOOGLE_TEST_RECAPTCHA_SITE_KEY) {
      warnings.push(
        "RECAPTCHA_SITE_KEY is Google's published test site key, which is meant for automated testing and shows a testing banner on the widget, not for a real site. Create real keys in the reCAPTCHA admin console."
      );
    } else {
      const problems = recaptchaSiteKeyWeaknesses(siteKey);
      if (problems.length > 0) {
        warnings.push(
          `RECAPTCHA_SITE_KEY looks wrong: it ${problems.join(" and ")}. A site key the widget cannot start with leaves nobody able to tick the box, and the form then refuses email sign-in, registration and password reset with "Confirm you are not a robot first".`
        );
      }
    }
  }

  if (secret !== "") {
    if (secret.trim() === GOOGLE_TEST_RECAPTCHA_SECRET) {
      warnings.push(
        "RECAPTCHA_SECRET_KEY is Google's published test secret, which passes every verification, so the checkbox shows and protects nothing. Create real keys in the reCAPTCHA admin console."
      );
    } else {
      const problems = recaptchaSecretWeaknesses(secret, siteKey);
      if (problems.length > 0) {
        warnings.push(
          `RECAPTCHA_SECRET_KEY looks wrong: it ${problems.join(" and ")}. A secret Google rejects fails the check closed, so every email sign-in, registration and password reset would be refused, and the reason (invalid-input-secret) is only in the server log.`
        );
      }
    }
  }
  return warnings;
}

/** Warn in production when reCAPTCHA is off. */
export function recaptchaOffWarnings(
  siteKey: string,
  secret: string,
  canSignIn: boolean,
  production: boolean
): string[] {
  if (!canSignIn || !production) return [];
  if (siteKey.trim() !== "" || secret.trim() !== "") return [];
  return [
    "RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY are not set, so email registration, sign-in and password reset have no robot check: they are limited only by the rate limiters. That is fine for a deployment you control; set both keys to protect a public one.",
  ];
}

// OAUTH_SERVER_URL is axios's baseURL; credentials in it would be logged.
export function oauthServerUrlWarning(url: string): string | null {
  if (url === "") {
    return null;
  }
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (
    parsed === null ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:")
  ) {
    const quoted = /^\s*["'`]|["'`]\s*$/.test(url);
    return `OAUTH_SERVER_URL looks wrong: it is not an absolute http(s) URL${quoted ? " (it begins or ends with a quote, usually pasted in by mistake)" : ""}, so every portal sign-in would fail at the token exchange. Give it as scheme, host and optional port, for example https://oauth.example.com.`;
  }
  const found: string[] = [];
  if (parsed.username !== "" || parsed.password !== "") {
    found.push(
      "contains a username or password, which are sent as HTTP Basic auth on every call and printed in the startup log line"
    );
  }
  const host = parsed.hostname;
  if (
    parsed.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(host) &&
    !host.endsWith(".localhost")
  ) {
    found.push(
      "uses http:// to a real host, so the sign-in code and the access token cross the network in clear text"
    );
  }
  return found.length > 0
    ? `OAUTH_SERVER_URL looks wrong: it ${found.join(" and ")}. Give it as https://host with no credentials.`
    : null;
}

// Judged exactly as oauth.ts builds `${value}/app-auth`. Never echoed.
export function oauthPortalUrlWarning(raw: string): string | null {
  if (raw === "") {
    return null;
  }
  const rebuild =
    "It is compiled into the client at build time, so correcting it needs a rebuild and redeploy, not a restart.";
  let url: URL | null = null;
  try {
    url = new URL(`${raw}/app-auth`);
  } catch {
    url = null;
  }
  // `https://` alone would parse with `app-auth` as the host.
  if (
    url === null ||
    (url.search === "" &&
      url.hash === "" &&
      !url.pathname.endsWith("/app-auth"))
  ) {
    const quoted = /^\s*["'`]|["'`]\s*$/.test(raw);
    return `VITE_OAUTH_PORTAL_URL looks wrong: it is not an absolute http(s) URL${quoted ? " (it begins or ends with a quote, usually pasted in by mistake)" : ""}, or has trailing whitespace, so the sign-in link cannot be built, or is built for the wrong address, instead of sending anyone to the portal. Give it as scheme, host and optional port, for example https://portal.example.com. ${rebuild}`;
  }
  const found: string[] = [];
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    found.push("does not use http or https");
  }
  if (url.username !== "" || url.password !== "") {
    found.push(
      "contains a username or password, which would be sent with every sign-in link"
    );
  }
  if (url.search !== "" || url.hash !== "") {
    found.push(
      "has a query or fragment, so /app-auth is appended inside it and the sign-in link points at the wrong address"
    );
  } else if (/\/\s*$/.test(raw)) {
    found.push(
      "ends with a slash, so the sign-in link has a double slash (//app-auth) that the portal may not route"
    );
  }
  const loopback =
    LOOPBACK_HOSTNAMES.includes(url.hostname) ||
    url.hostname.endsWith(".localhost");
  if (url.protocol === "http:" && !loopback) {
    found.push(
      "uses http:// to a real host, so the sign-in page loads over a connection anyone on the path can read"
    );
  }
  return found.length > 0
    ? `VITE_OAUTH_PORTAL_URL looks wrong: it ${found.join(" and ")}. Give it as https://host with no credentials, query or trailing slash. ${rebuild}`
    : null;
}

export function googleClientSecretWeaknesses(secret: string): string[] {
  const found: string[] = [];
  if (/\s/.test(secret)) {
    found.push(
      "contains whitespace (a trailing newline from a secrets file counts), which a client secret never does and which is sent to Google as written"
    );
  }
  const value = secret.trim();
  if (/^["'`]/.test(value) || /["'`]$/.test(value)) {
    found.push(
      "is wrapped in quotes, which Google would see as part of the secret"
    );
  }
  if (value.startsWith("{") || /"client_secret"/.test(value)) {
    found.push(
      "looks like the downloaded JSON file rather than the secret inside it"
    );
  }
  if (found.length === 0 && /[^A-Za-z0-9_-]/.test(secret)) {
    found.push(
      "contains characters a Google client secret does not have (they are letters, digits, - and _)"
    );
  }
  if (
    PLACEHOLDER_GOOGLE_SECRETS.includes(
      value.toLowerCase().replace(/[\s._-]/g, "")
    )
  ) {
    found.push("is a placeholder name, not a secret");
  }
  return found;
}

export function googleWarnings(
  id: string,
  secret: string,
  publicOrigin: string | undefined
): string[] {
  if (id === "" && secret === "") {
    return [];
  }
  const warnings: string[] = [];

  const missing = [
    ...(id === "" ? ["GOOGLE_CLIENT_ID"] : []),
    ...(secret === "" ? ["GOOGLE_CLIENT_SECRET"] : []),
    ...(publicOrigin === "" ? ["PUBLIC_ORIGIN"] : []),
  ];
  if (missing.length > 0) {
    const set = [
      ...(id !== "" ? ["GOOGLE_CLIENT_ID"] : []),
      ...(secret !== "" ? ["GOOGLE_CLIENT_SECRET"] : []),
    ];
    warnings.push(
      `${set.join(" and ")} ${set.length > 1 ? "are" : "is"} set but ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not, so Google sign-in stays off and its button is not shown. It needs the client ID, the client secret and PUBLIC_ORIGIN, which the redirect URI is built from.`
    );
  }

  if (id !== "") {
    const problems = googleClientIdWeaknesses(id);
    if (problems.length > 0) {
      warnings.push(
        `GOOGLE_CLIENT_ID looks wrong: it ${problems.join(" and ")}. Copy it exactly from the Google Cloud console, an OAuth client of type "Web application".`
      );
    }
  }
  if (secret !== "") {
    if (secret.trim().toLowerCase().endsWith(GOOGLE_ID_SUFFIX)) {
      warnings.push(
        `GOOGLE_CLIENT_SECRET ends in ${GOOGLE_ID_SUFFIX}, which is how a client ID ends, so the ID and the secret may be pasted the wrong way round.`
      );
    } else {
      const problems = googleClientSecretWeaknesses(secret);
      if (problems.length > 0) {
        warnings.push(
          `GOOGLE_CLIENT_SECRET looks wrong: it ${problems.join(" and ")}. Copy it exactly from the Google Cloud console. It is only used when Google returns the sign-in code, so a wrong one fails every Google sign-in after the person has already approved it.`
        );
      }
    }
  }
  return warnings;
}

export function emailFromWeaknesses(
  from: string,
  localSink: boolean
): string[] {
  const value = from.trim();
  const found: string[] = [];

  // Raw value: it goes into JSON unmodified.
  if (/[\u0000-\u001f\u007f]/.test(from)) {
    found.push(
      "contains a newline or control character, which no mailbox holds and which some providers copy into a header"
    );
    return found;
  }

  const wrapped = /^(["'`])([^"'`]*)\1$/.test(value);
  const unwrapped = wrapped ? value.slice(1, -1).trim() : value;
  if (wrapped) {
    found.push(
      "is wrapped in quotes, which the provider would see as part of the address"
    );
  }

  const angled = /^(.*?)\s*<([^<>]*)>$/.exec(unwrapped);
  const address = angled ? angled[2].trim() : unwrapped;

  if (!address.includes("@")) {
    found.push(
      angled
        ? "has nothing like an address between its angle brackets"
        : "contains no @, so it is not an address"
    );
    return found;
  }
  if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+$/.test(address)) {
    found.push(
      angled
        ? "has something other than a single address between its angle brackets"
        : "is not a single address: it has spaces, several addresses or stray characters (a name needs the form Name <address>)"
    );
    return found;
  }

  const domain = address.slice(address.lastIndexOf("@") + 1).toLowerCase();
  if (
    !localSink &&
    (PLACEHOLDER_SENDER_DOMAINS.includes(domain) ||
      RESERVED_SENDER_SUFFIXES.some(suffix => domain.endsWith(suffix)))
  ) {
    found.push(
      "sends from a placeholder or reserved domain, which no provider can have verified for you"
    );
  }
  return found;
}

export function emailWarnings(
  url: string,
  key: string,
  from: string,
  publicOrigin: string | undefined
): string[] {
  const values = [url, key, from];
  const set = EMAIL_VARIABLES.filter((_, i) => values[i] !== "");
  if (set.length === 0) {
    return [];
  }
  const warnings: string[] = [];

  const missing = EMAIL_VARIABLES.filter((_, i) => values[i] === "");
  if (missing.length > 0) {
    warnings.push(
      `${set.join(" and ")} ${set.length > 1 ? "are" : "is"} set but ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not, so email stays off: sign-up says it is unavailable and password reset sends nothing. Email needs all three of ${EMAIL_VARIABLES.join(", ")}.`
    );
  }

  const blank = EMAIL_VARIABLES.filter(
    (_, i) => values[i] !== "" && values[i].trim() === ""
  );
  if (blank.length > 0) {
    warnings.push(
      `${blank.join(" and ")} ${blank.length > 1 ? "are" : "is"} only whitespace, which the server counts as set, so email is on and every send fails.`
    );
  }

  if (from.trim() !== "") {
    let localSink = false;
    try {
      const host = new URL(url).hostname;
      localSink =
        ["localhost", "127.0.0.1", "[::1]"].includes(host) ||
        host.endsWith(".localhost");
    } catch {
      localSink = false;
    }
    const fromProblems = emailFromWeaknesses(from, localSink);
    if (fromProblems.length > 0) {
      warnings.push(
        `EMAIL_FROM looks wrong: it ${fromProblems.join(" and ")}. Give it as an address or as Name <address>, at a domain your email provider has verified. Email stays on, so the provider would reject every send and a password reset would be reported as sent and not be.`
      );
    }
  }

  if (key.trim() !== "") {
    const keyProblems = emailKeyWeaknesses(key);
    if (keyProblems.length > 0) {
      warnings.push(
        `EMAIL_API_KEY looks wrong: it ${keyProblems.join(" and ")}. Paste the key exactly as the provider shows it, with no quotes and no prefix. Email stays on, so sends would fail and a password reset would be reported as sent and not be.`
      );
    }
  }

  if (url !== "" && url.trim() !== "") {
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    if (
      parsed === null ||
      (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    ) {
      warnings.push(
        "EMAIL_API_URL is not an absolute http(s) URL, so every email send fails to start. Registration would create the account and then fail to send its confirmation, and a password reset would be reported as sent and not be. Give it in full, for example https://api.resend.com/emails."
      );
    } else {
      if (parsed.username !== "" || parsed.password !== "") {
        warnings.push(
          "EMAIL_API_URL contains a username or password, which fetch refuses, so every email send fails. Put the key in EMAIL_API_KEY, which is sent as a Bearer token."
        );
      }
      const loopback =
        ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) ||
        parsed.hostname.endsWith(".localhost");
      if (parsed.protocol === "http:" && !loopback) {
        warnings.push(
          "EMAIL_API_URL uses http://, so EMAIL_API_KEY travels in clear text in the Authorization header of every send. Use https://."
        );
      }
      // Likely the API base rather than the send endpoint.
      if (
        parsed.pathname === "/" &&
        parsed.search === "" &&
        parsed.hash === "" &&
        !loopback
      ) {
        warnings.push(
          "EMAIL_API_URL has no path, so every send would be posted to the root of the host, and a provider's send endpoint normally has one (for example https://api.resend.com/emails). Give the full endpoint, unless your provider really takes sends at its root."
        );
      }
    }
  }

  if (missing.length === 0 && publicOrigin === "") {
    warnings.push(
      "Email is configured but PUBLIC_ORIGIN is not set, and every confirmation and reset link is built from it, so a new registration would create the account and then fail to send its link, and password reset would send nothing. Set PUBLIC_ORIGIN (on Render it falls back to RENDER_EXTERNAL_URL)."
    );
  }
  return warnings;
}

// What changing the secret costs, said wherever it is advised.
const CHANGE_COST =
  "Changing it signs everyone out and invalidates every two-step enrolment, so do it when that is acceptable; the server runs as it is until then.";

// Startup warnings, not refusals: changing a weak secret would sign everyone
// out. Flood limits are per process, so warn when running several.
export function instanceWarnings(
  webConcurrency: string,
  nodeAppInstance: string
): string[] {
  const workers = Number(webConcurrency.trim());
  const several =
    (Number.isInteger(workers) && workers > 1) || nodeAppInstance.trim() !== "";

  return several
    ? [
        "This looks like more than one server process (WEB_CONCURRENCY or NODE_APP_INSTANCE is set). The per-address limits on API requests and on collaboration handshakes are counted in each process's memory, so they are multiplied by the number of processes. Sign-in, two-step, AI, backup and invitation limits are shared through the database and are not affected.",
      ]
    : [];
}

/** JWT_SECRET_PREVIOUS only verifies. Never echoed. */
export function previousSecretWarnings(
  current: string,
  previous: string
): string[] {
  if (previous.trim() === "") return [];
  if (current.trim() === "") {
    return [
      "JWT_SECRET_PREVIOUS is set but JWT_SECRET is not, so new sign-ins cannot be signed. JWT_SECRET_PREVIOUS only keeps the value JWT_SECRET replaced working; it is not a substitute for it.",
    ];
  }
  if (previous === current) {
    return [
      "JWT_SECRET_PREVIOUS is the same as JWT_SECRET, so it does nothing. To rotate, set JWT_SECRET to the new value and JWT_SECRET_PREVIOUS to the old one; remove JWT_SECRET_PREVIOUS once sessions and two-step enrolments have moved over, because a retired secret that still verifies is a secret that still forges.",
    ];
  }
  return [];
}

export function configWarnings(env: Checked = ENV): string[] {
  const warnings: string[] = [];
  const canSignIn = env.databaseUrl.trim() !== "";
  const secret = env.cookieSecret;

  warnings.push(
    ...instanceWarnings(env.webConcurrency ?? "", env.nodeAppInstance ?? "")
  );
  warnings.push(
    ...previousSecretWarnings(secret, env.cookieSecretPrevious ?? "")
  );

  if (canSignIn) {
    warnings.push(
      ...databaseTlsWarnings(env.databaseUrl, env.nodeEnv === "production")
    );
  }

  if (
    env.nodeTlsRejectUnauthorized !== undefined ||
    env.nodeExtraCaCerts !== undefined ||
    env.awsCaBundle !== undefined
  ) {
    warnings.push(
      ...outboundTlsWarnings(
        env.nodeEnv === "production",
        env.nodeTlsRejectUnauthorized ?? "",
        env.nodeExtraCaCerts ?? "",
        env.awsCaBundle ?? "",
        env.s3Bucket ?? ""
      )
    );
  }

  if (env.recaptchaSecretKey !== undefined) {
    warnings.push(
      ...recaptchaWarnings(env.recaptchaSiteKey ?? "", env.recaptchaSecretKey)
    );
  }
  warnings.push(
    ...recaptchaOffWarnings(
      env.recaptchaSiteKey ?? "",
      env.recaptchaSecretKey ?? "",
      canSignIn,
      env.nodeEnv === "production"
    )
  );

  const badForge =
    env.forgeApiUrl === undefined ? null : forgeApiUrlWarning(env.forgeApiUrl);
  if (badForge) {
    warnings.push(badForge);
  }

  if (env.ownerOpenId !== undefined) {
    warnings.push(...ownerOpenIdWarnings(env.ownerOpenId, canSignIn));
  }

  const badForgeKey =
    env.forgeApiKey === undefined ? null : forgeApiKeyWarning(env.forgeApiKey);
  if (badForgeKey) {
    warnings.push(badForgeKey);
  }

  const badOauth =
    env.oAuthServerUrl === undefined
      ? null
      : oauthServerUrlWarning(env.oAuthServerUrl);
  if (badOauth) {
    warnings.push(badOauth);
  }

  const badPortal =
    env.oauthPortalUrl === undefined
      ? null
      : oauthPortalUrlWarning(env.oauthPortalUrl);
  if (badPortal) {
    warnings.push(badPortal);
  }

  if (env.viteVariableNames !== undefined) {
    const exposed = viteCredentialWarning(env.viteVariableNames);
    if (exposed) {
      warnings.push(exposed);
    }
  }

  if (env.forgeTranscriptionModel !== undefined) {
    warnings.push(
      ...forgeTranscriptionModelWarnings(env.forgeTranscriptionModel)
    );
  }

  if (env.forgeModel !== undefined) {
    warnings.push(...forgeModelWarnings(env.forgeModel, env.forgeApiUrl ?? ""));
  }

  if (env.googleClientId !== undefined) {
    warnings.push(
      ...googleWarnings(
        env.googleClientId,
        env.googleClientSecret ?? "",
        env.publicOrigin
      )
    );
  }

  if (env.emailApiUrl !== undefined) {
    warnings.push(
      ...emailWarnings(
        env.emailApiUrl,
        env.emailApiKey ?? "",
        env.emailFrom ?? "",
        env.publicOrigin
      )
    );
  }

  if (env.s3Bucket !== undefined) {
    warnings.push(
      ...s3Warnings(env.s3Bucket, env.s3Region ?? "", env.s3Endpoint ?? "")
    );
  }

  if (
    env.s3Bucket !== undefined &&
    (env.awsAccessKeyId !== undefined ||
      env.awsSecretAccessKey !== undefined ||
      env.awsSessionToken !== undefined)
  ) {
    warnings.push(
      ...awsCredentialWarnings(
        env.s3Bucket,
        env.awsAccessKeyId ?? "",
        env.awsSecretAccessKey ?? "",
        env.awsSessionToken ?? ""
      )
    );
  }

  if (env.awsProfile !== undefined) {
    warnings.push(
      ...awsProfileWarnings(
        env.s3Bucket ?? "",
        env.awsProfile,
        env.awsAccessKeyId ?? "",
        env.awsSecretAccessKey ?? ""
      )
    );
  }

  if (env.awsConfigFile !== undefined) {
    const unreadable = awsConfigFileWarning(
      env.s3Bucket ?? "",
      env.awsConfigFile,
      env.awsAccessKeyId ?? "",
      env.awsSecretAccessKey ?? "",
      env.awsProfile ?? ""
    );
    if (unreadable) {
      warnings.push(unreadable);
    }
  }

  if (env.awsCredentialsFile !== undefined) {
    const unreadable = awsCredentialsFileWarning(
      env.s3Bucket ?? "",
      env.awsCredentialsFile,
      env.awsAccessKeyId ?? "",
      env.awsSecretAccessKey ?? "",
      env.awsProfile ?? ""
    );
    if (unreadable) {
      warnings.push(unreadable);
    }
  }

  if (env.awsEc2MetadataDisabled !== undefined) {
    const disabled = awsEc2MetadataDisabledWarning(
      env.s3Bucket ?? "",
      env.awsEc2MetadataDisabled,
      env.awsAccessKeyId ?? "",
      env.awsSecretAccessKey ?? "",
      env.awsProfile ?? "",
      env.awsContainerCredentialsUri ?? ""
    );
    if (disabled) {
      warnings.push(disabled);
    }
  }

  if (
    env.awsContainerCredentialsRelativeUri !== undefined ||
    env.awsContainerCredentialsFullUri !== undefined
  ) {
    warnings.push(
      ...awsContainerCredentialsWarnings(
        env.s3Bucket ?? "",
        env.awsContainerCredentialsRelativeUri ?? "",
        env.awsContainerCredentialsFullUri ?? "",
        env.awsContainerAuthorizationTokenFile ?? "",
        env.awsAccessKeyId ?? "",
        env.awsSecretAccessKey ?? "",
        env.awsProfile ?? "",
        (env.awsWebIdentityTokenFile ?? "") !== "" &&
          (env.awsRoleArn ?? "") !== ""
      )
    );
  }

  if (
    env.awsWebIdentityTokenFile !== undefined ||
    env.awsRoleArn !== undefined
  ) {
    warnings.push(
      ...awsWebIdentityWarnings(
        env.s3Bucket ?? "",
        env.awsWebIdentityTokenFile ?? "",
        env.awsRoleArn ?? "",
        env.awsAccessKeyId ?? "",
        env.awsSecretAccessKey ?? "",
        env.awsProfile ?? ""
      )
    );
  }

  if (
    env.awsRequestChecksumCalculation !== undefined ||
    env.awsResponseChecksumValidation !== undefined
  ) {
    warnings.push(
      ...awsChecksumWarnings(
        env.s3Bucket ?? "",
        env.awsRequestChecksumCalculation ?? "",
        env.awsResponseChecksumValidation ?? ""
      )
    );
  }

  if (env.awsDefaultsMode !== undefined) {
    const defaultsMode = awsDefaultsModeWarning(
      env.s3Bucket ?? "",
      env.awsDefaultsMode
    );
    if (defaultsMode) {
      warnings.push(defaultsMode);
    }
  }

  if (env.awsMaxAttempts !== undefined || env.awsRetryMode !== undefined) {
    warnings.push(
      ...awsRetryWarnings(
        env.s3Bucket ?? "",
        env.awsMaxAttempts ?? "",
        env.awsRetryMode ?? ""
      )
    );
  }

  if (env.awsEndpointUrl !== undefined || env.awsEndpointUrlS3 !== undefined) {
    warnings.push(
      ...awsEndpointUrlWarnings(
        env.s3Bucket ?? "",
        env.s3Endpoint ?? "",
        env.awsEndpointUrl ?? "",
        env.awsEndpointUrlS3 ?? "",
        env.awsIgnoreEndpointUrls ?? ""
      )
    );
  }

  if (env.awsUseDualstackEndpoint !== undefined) {
    warnings.push(
      ...awsDualstackEndpointWarnings(
        env.s3Bucket ?? "",
        env.s3Endpoint ?? "",
        env.awsUseDualstackEndpoint,
        env.awsEndpointUrl ?? "",
        env.awsEndpointUrlS3 ?? "",
        env.awsIgnoreEndpointUrls ?? ""
      )
    );
  }

  if (env.awsUseFipsEndpoint !== undefined) {
    warnings.push(
      ...awsFipsEndpointWarnings(
        env.s3Bucket ?? "",
        env.s3Region ?? "",
        env.s3Endpoint ?? "",
        env.awsUseFipsEndpoint,
        env.awsEndpointUrl ?? "",
        env.awsEndpointUrlS3 ?? "",
        env.awsIgnoreEndpointUrls ?? ""
      )
    );
  }

  if (env.awsS3UsEast1RegionalEndpoint !== undefined) {
    const ignored = awsS3UsEast1RegionalEndpointWarning(
      env.s3Bucket ?? "",
      env.awsS3UsEast1RegionalEndpoint
    );
    if (ignored) {
      warnings.push(ignored);
    }
  }

  if (env.awsRegion !== undefined) {
    const wrongRegion = awsRegionWarning(
      env.s3Bucket ?? "",
      env.s3Region ?? "",
      env.awsRegion
    );
    if (wrongRegion) {
      warnings.push(wrongRegion);
    }
  }

  if (env.awsDefaultRegion !== undefined) {
    const wrongDefaultRegion = awsDefaultRegionWarning(
      env.s3Bucket ?? "",
      env.s3Region ?? "",
      env.awsRegion ?? "",
      env.awsDefaultRegion
    );
    if (wrongDefaultRegion) {
      warnings.push(wrongDefaultRegion);
    }
  }

  if (env.s3AccessKeyId !== undefined || env.s3SecretAccessKey !== undefined) {
    warnings.push(
      ...s3IgnoredCredentialWarnings(
        env.s3AccessKeyId ?? "",
        env.s3SecretAccessKey ?? ""
      )
    );
  }

  if (env.demoLimitSalt !== undefined) {
    warnings.push(...demoSaltWarnings(env.demoLimitSalt, canSignIn));
  }

  if (env.chatServiceSecret !== undefined) {
    warnings.push(...chatServiceSecretWarnings(env.chatServiceSecret));
  }

  const badOrigin =
    env.publicOrigin === undefined
      ? null
      : publicOriginWarning(
          env.publicOrigin,
          env.nodeEnv === "production",
          env.publicOriginVar
        );
  if (badOrigin) {
    warnings.push(badOrigin);
  }

  if (
    env.noProxy !== undefined &&
    (env.httpProxy !== undefined ||
      env.httpsProxy !== undefined ||
      env.allProxy !== undefined)
  ) {
    warnings.push(
      ...noProxyWarnings(
        env.noProxy,
        env.httpProxy ?? "",
        env.httpsProxy ?? "",
        env.allProxy ?? "",
        env.nodeUseEnvProxy ?? "",
        [
          {
            name: "OAUTH_SERVER_URL",
            url: env.oAuthServerUrl ?? "",
            stack: "axios",
          },
          {
            name: "BUILT_IN_FORGE_API_URL",
            url: env.forgeApiUrl ?? "",
            stack: "fetch",
          },
          { name: "EMAIL_API_URL", url: env.emailApiUrl ?? "", stack: "fetch" },
        ]
      )
    );
  }

  if (
    env.httpProxy !== undefined ||
    env.httpsProxy !== undefined ||
    env.allProxy !== undefined
  ) {
    warnings.push(
      ...outboundProxyWarnings(
        env.httpProxy ?? "",
        env.httpsProxy ?? "",
        env.nodeUseEnvProxy ?? "",
        env.allProxy ?? ""
      )
    );
  }

  const badHops =
    env.proxyHops === undefined
      ? null
      : proxyHopsWarning(env.proxyHops, env.nodeEnv === "production");
  if (badHops) {
    warnings.push(badHops);
  }

  // Absent from the object is not the same as unset: ENV always carries it.
  const badNodeEnv =
    env.nodeEnv === undefined ? null : nodeEnvWarning(env.nodeEnv);
  if (badNodeEnv) {
    warnings.push(badNodeEnv);
  }

  // An empty or whitespace-only secret is configProblems' business, not this.
  if (canSignIn && secret.trim() !== "" && secret.length < MIN_SECRET_LENGTH) {
    warnings.push(
      `JWT_SECRET is only ${secret.length} characters long, and it signs every session and derives the key that encrypts two-step secrets. Use at least ${MIN_SECRET_LENGTH}, for example \`openssl rand -hex 32\`. ${CHANGE_COST}`
    );
  }

  // Only for a secret that is already long enough: a short one has been told to
  // be replaced, and saying it twice is noise.
  if (canSignIn && secret.length >= MIN_SECRET_LENGTH) {
    const weaknesses = secretWeaknesses(secret);
    if (weaknesses.length > 0) {
      warnings.push(
        `JWT_SECRET is long enough but looks guessable: it ${weaknesses.join(" and ")}. It signs every session and derives the key that encrypts two-step secrets, so use something random, for example \`openssl rand -hex 32\`. ${CHANGE_COST}`
      );
    }
  }

  // A wrong app id only breaks portal sign-in.
  if (canSignIn && env.appId.trim() !== "") {
    const weaknesses = appIdWeaknesses(env.appId);
    if (weaknesses.length > 0) {
      warnings.push(
        `VITE_APP_ID looks wrong: it ${weaknesses.join(" and ")}. It is sent to the sign-in portal as the app id, so portal sign-in would fail; email and Google sign-in do not use it, and sessions already issued are unaffected. It is compiled into the client at build time, so correcting it needs a rebuild and redeploy, not a restart.`
      );
    }
  }

  return warnings;
}

export function assertStartupConfig(env: Checked = ENV) {
  const problems = configProblems(env);
  if (problems.length > 0) {
    throw new Error(
      `Invalid configuration:\n${problems.map(p => `  - ${p}`).join("\n")}`
    );
  }
}
