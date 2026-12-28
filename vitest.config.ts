import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import path from "path";

const templateRoot = path.resolve(import.meta.dirname);

export default defineConfig({
  root: templateRoot,
  // Needed to parse JSX in tests.
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(templateRoot, "client", "src"),
      "@shared": path.resolve(templateRoot, "shared"),
      "@assets": path.resolve(templateRoot, "attached_assets"),
    },
  },
  test: {
    setupFiles: ["./vitest.setup.ts"],
    // Client tests need a DOM; server tests run on node.
    projects: [
      {
        extends: true,
        test: {
          name: "server",
          // Child-process tests need a longer timeout.
          testTimeout: 30_000,
          // drizzle/ and shared/ run in node and must be listed, or they are
          // never collected.
          include: [
            "server/**/*.test.ts",
            "server/**/*.spec.ts",
            "shared/**/*.test.ts",
            "drizzle/**/*.test.ts",
          ],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "client",
          // Include .tsx as well, or component tests are silently skipped.
          include: [
            "client/**/*.test.ts",
            "client/**/*.test.tsx",
            "client/**/*.spec.ts",
            "client/**/*.spec.tsx",
          ],
          environment: "jsdom",
          // Order matters; the client setup cannot load on node.
          setupFiles: ["./vitest.setup.ts", "./vitest.setup.client.ts"],
        },
      },
    ],
  },
});
