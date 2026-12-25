import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/** render.yaml must declare what the server reads. */

const ROOT = resolve(process.cwd());

/** Set by the platform for every service; never declared by us. */
const PLATFORM_PROVIDED = new Set([
  "PORT",
  "NODE_ENV",
  // Render sets this to the service's own URL. env.ts falls back to it so a
  // Blueprint deploy needs no URL pasted back in.
  "RENDER_EXTERNAL_URL",
]);

/** Read only for startup warnings, so deliberately not in the Blueprint. */
const WARNED_ABOUT_ONLY = new Set([
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_REGION",
  "AWS_DEFAULT_REGION",
  "AWS_PROFILE",
  "AWS_USE_FIPS_ENDPOINT",
  "AWS_USE_DUALSTACK_ENDPOINT",
  "AWS_EC2_METADATA_DISABLED",
  "AWS_CONFIG_FILE",
  "AWS_SHARED_CREDENTIALS_FILE",
  "AWS_WEB_IDENTITY_TOKEN_FILE",
  "AWS_ROLE_ARN",
  "AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE",
  "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI",
  "AWS_CONTAINER_CREDENTIALS_FULL_URI",
  "AWS_S3_US_EAST_1_REGIONAL_ENDPOINT",
  "AWS_ENDPOINT_URL",
  "AWS_ENDPOINT_URL_S3",
  "AWS_IGNORE_CONFIGURED_ENDPOINT_URLS",
  "AWS_REQUEST_CHECKSUM_CALCULATION",
  "AWS_RESPONSE_CHECKSUM_VALIDATION",
  "AWS_MAX_ATTEMPTS",
  "AWS_RETRY_MODE",
  "AWS_DEFAULTS_MODE",
  "NODE_TLS_REJECT_UNAUTHORIZED",
  "NODE_EXTRA_CA_CERTS",
  "AWS_CA_BUNDLE",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NODE_USE_ENV_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "WEB_CONCURRENCY",
  "NODE_APP_INSTANCE",
]);

function serverSources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...serverSources(full));
    else if (full.endsWith(".ts") && !full.endsWith(".test.ts"))
      found.push(full);
  }
  return found;
}

function envVarsRead(): Set<string> {
  const names = new Set<string>();
  for (const file of serverSources(join(ROOT, "server"))) {
    for (const match of readFileSync(file, "utf8").matchAll(
      /process\.env\.([A-Z0-9_]+)/g
    )) {
      names.add(match[1]);
    }
  }
  return names;
}

function envVarsDeclared(): Set<string> {
  const yaml = readFileSync(join(ROOT, "render.yaml"), "utf8");
  return new Set(
    [...yaml.matchAll(/- key: ([A-Z0-9_]+)/g)].map(match => match[1])
  );
}

describe("render.yaml", () => {
  it("finds the sources to scan", () => {
    // A broken glob would make the assertion below vacuously true.
    expect(serverSources(join(ROOT, "server")).length).toBeGreaterThan(10);
  });

  it("declares every environment variable the server reads", () => {
    const undeclared = [...envVarsRead()]
      .filter(name => !PLATFORM_PROVIDED.has(name))
      .filter(name => !WARNED_ABOUT_ONLY.has(name))
      .filter(name => !envVarsDeclared().has(name))
      .sort();

    expect(undeclared).toEqual([]);
  });

  it("keeps the build and start commands the app actually has", () => {
    const yaml = readFileSync(join(ROOT, "render.yaml"), "utf8");
    const scripts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
      .scripts as Record<string, string>;

    // The Blueprint runs these by name; renaming one in package.json without
    // touching render.yaml breaks the deploy and nothing else.
    expect(yaml).toContain("pnpm build");
    expect(yaml).toContain("pnpm start");
    expect(scripts.build).toBeTruthy();
    expect(scripts.start).toBeTruthy();
  });

  it("health-checks a path the server answers without a session", () => {
    const yaml = readFileSync(join(ROOT, "render.yaml"), "utf8");
    // `/` is served by express.static, so it answers a bare health probe with
    // no Accept header — which the SPA fallback deliberately would not.
    expect(yaml).toMatch(/healthCheckPath:\s*\/\s*$/m);
  });
});
