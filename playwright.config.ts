/**
 * Real browser against the real build, in local mode so no database is
 * needed. Run `pnpm build` first, then `pnpm test:e2e`.
 */
import { defineConfig } from "@playwright/test";

const PORT = 5199;

// Allows overriding the Chromium path.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    launchOptions: {
      executablePath,
      // Quiet Chromium's own background requests.
      args: [
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-client-side-phishing-detection",
        "--disable-sync",
      ],
    },
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: {
    // Built server, throwaway JWT_SECRET, no database. Does not build.
    command: `node dist/index.js`,
    // "/" because the SPA fallback 404s the probe, which sends no Accept:
    // text/html.
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: {
      NODE_ENV: "production",
      PORT: String(PORT),
      JWT_SECRET: "e2e-test-secret-not-used-for-anything",
    },
  },
});
