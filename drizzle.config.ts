import { defineConfig } from "drizzle-kit";

const connectionString = process.env.DATABASE_URL;

// `generate` needs no database.
const command = process.argv[2];
const needsConnection = command !== undefined && command !== "generate";

if (!connectionString && needsConnection) {
  throw new Error(`DATABASE_URL is required to run "drizzle-kit ${command}"`);
}

export default defineConfig({
  schema: "./drizzle/schema.ts",
  out: "./drizzle",
  dialect: "mysql",
  dbCredentials: {
    url: connectionString ?? "mysql://localhost:3306/unused",
  },
});
