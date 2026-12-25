import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const dir = join(import.meta.dirname);
const migrations = readdirSync(dir).filter(f => f.endsWith(".sql"));

/**
 * MySQL can rewrite a bare `timestamp` to NOT NULL with defaults, so
 * generated SQL must say NULL.
 */
describe("migration SQL", () => {
  it("has migrations to check", () => {
    expect(migrations.length).toBeGreaterThan(0);
  });

  it.each(migrations)("declares nullable timestamps explicitly in %s", file => {
    const sql = readFileSync(join(dir, file), "utf8");

    // A bare `timestamp` at the end of a column definition — no NULL, no NOT
    // NULL, no DEFAULT — is the vulnerable shape.
    const bare = sql
      .split("\n")
      .filter(line => /`\w+` timestamp\s*,?\s*$/i.test(line))
      .map(line => line.trim());

    expect(bare).toEqual([]);
  });
});

/**
 * A foreign key added to existing data needs an orphan cleanup first, since
 * MySQL cannot roll back DDL.
 */
describe("foreign keys in migration SQL", () => {
  const FK =
    /ALTER TABLE `(\w+)` ADD CONSTRAINT `\w+` FOREIGN KEY \(`(\w+)`\) REFERENCES `(\w+)`\(`(\w+)`\)/g;

  it.each(migrations)(
    "cleans up orphans before each constraint in %s",
    file => {
      const statements = readFileSync(join(dir, file), "utf8")
        .split("--> statement-breakpoint")
        // Comments are explanation, not statements: a sentence that mentions
        // ADD CONSTRAINT must not count as one.
        .map(statement =>
          statement
            .split("\n")
            .filter(line => !line.trim().startsWith("--"))
            .join("\n")
        );

      const unguarded: string[] = [];

      statements.forEach((statement, index) => {
        for (const match of statement.matchAll(FK)) {
          const [, table, column, parent, parentKey] = match;
          const before = statements.slice(0, index).join("\n");

          const deletes = new RegExp(
            `DELETE FROM \`${table}\`[^;]*\`${column}\` NOT IN \\(SELECT \`${parentKey}\` FROM \`${parent}\`\\)`
          );
          const clears = new RegExp(
            `UPDATE \`${table}\` SET \`${column}\` = NULL[^;]*\`${column}\` NOT IN \\(SELECT \`${parentKey}\` FROM \`${parent}\`\\)`
          );

          if (!deletes.test(before) && !clears.test(before)) {
            unguarded.push(`${table}.${column} -> ${parent}.${parentKey}`);
          }
        }
      });

      expect(unguarded).toEqual([]);
    }
  );

  it("finds the constraints it is meant to guard", () => {
    // A pattern that matches nothing would make the test above pass for ever.
    const all = migrations
      .map(file => readFileSync(join(dir, file), "utf8"))
      .join("\n");

    expect([...all.matchAll(FK)].length).toBeGreaterThanOrEqual(8);
  });
});
