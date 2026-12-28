import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * The client must not read VITE_ credentials. Checked in source, since CI
 * builds have no values.
 */

// cwd is the repo root.
const CLIENT_SRC = resolve(process.cwd(), "client", "src");

const CREDENTIAL_NAME = /KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|PRIVATE/i;

/** `import.meta.env.VITE_FOO` and `import.meta.env['VITE_FOO']`. */
const ENV_READ =
  /import\s*\.\s*meta\s*\.\s*env\s*(?:\.\s*(\w+)|\[\s*['"`](\w+)['"`]\s*\])/g;

function sourceFiles(dir: string): string[] {
  const found: string[] = [];

  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      found.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry)) {
      found.push(full);
    }
  }

  return found;
}

describe("client bundle secrets", () => {
  const files = sourceFiles(CLIENT_SRC);

  it("finds the client source to scan", () => {
    // A broken glob would make every assertion below vacuously true.
    expect(files.length).toBeGreaterThan(20);
  });

  it("never reads a credential from import.meta.env", () => {
    const offenders: string[] = [];

    for (const file of files) {
      if (file.endsWith("clientSecrets.test.ts")) continue;

      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(ENV_READ)) {
        const name = match[1] ?? match[2];
        if (CREDENTIAL_NAME.test(name)) {
          offenders.push(`${relative(CLIENT_SRC, file)} reads ${name}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it("never imports a server module into the page", () => {
    // The client must not import server password or session code.
    const offenders: string[] = [];

    for (const file of files) {
      if (file.endsWith("clientSecrets.test.ts")) continue;

      const source = readFileSync(file, "utf8");

      // The whole import, so `type` is read from this one.
      for (const match of source.matchAll(
        /\bimport\s+(type\s+)?[^;]*?from\s+['"`]([^'"`]*\.\.\/server\/[^'"`]*)['"`]/g
      )) {
        // `import type` is erased at compile time and reaches no bundle. The
        // tRPC client takes AppRouter that way and nothing else.
        if (match[1]) continue;
        offenders.push(`${relative(CLIENT_SRC, file)} imports ${match[2]}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it("does not build an Authorization header in the browser", () => {
    // The other half of the same mistake: even without a VITE_ variable, a
    // bearer token assembled client-side had to come from somewhere public.
    const offenders = files
      .filter(file => !file.endsWith("clientSecrets.test.ts"))
      .filter(file => /Bearer \$\{/.test(readFileSync(file, "utf8")))
      .map(file => relative(CLIENT_SRC, file));

    expect(offenders).toEqual([]);
  });
});
