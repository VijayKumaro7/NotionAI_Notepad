import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getTableColumns, getTableName } from "drizzle-orm";
import { MySqlTable } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import * as schema from "../drizzle/schema";

/**
 * `deleteAccountData` is the one deletion with no holding pen, and nothing
 * told its author a new user-owned table needed adding to it. A table is
 * user-owned when it has a column that holds a user id.
 */
const USER_COLUMNS = ["userId", "invitedBy", "createdBy"];

const source = readFileSync(join(__dirname, "db.ts"), "utf8");
const start = source.indexOf("export async function deleteAccountData");
const body = source.slice(start, source.indexOf("\n}\n", start));

const owned = Object.entries(schema).flatMap(([exportName, value]) =>
  value instanceof MySqlTable &&
  Object.keys(getTableColumns(value)).some(c => USER_COLUMNS.includes(c))
    ? [{ exportName, table: getTableName(value) }]
    : []
);

describe("deleteAccountData covers every table that holds a user id", () => {
  it("finds the tables it is meant to check", () => {
    expect(owned.length).toBeGreaterThanOrEqual(10);
    expect(body.length).toBeGreaterThan(500);
  });

  for (const { exportName, table } of owned) {
    it(`erases ${table}`, () => {
      expect(body).toMatch(new RegExp(`\\b${exportName}\\b`));
    });
  }
});
