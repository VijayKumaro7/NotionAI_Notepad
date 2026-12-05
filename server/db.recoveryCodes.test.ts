import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Replacing recovery codes is "delete the old set, insert the new one". Done as
 * two statements, an insert that fails leaves the account with two-step
 * verification on and no recovery codes at all: the old ones are already gone
 * and the new ones were never shown. This drives the real function against a
 * stand-in database whose transaction rolls back when its work throws.
 */
const state = vi.hoisted(() => ({
  codes: [] as Array<{ userId: number; codeHash: string }>,
  failInsert: false,
}));

vi.mock("drizzle-orm/mysql2", () => {
  const makeOps = (onWrite: () => void) => ({
    delete: () => ({
      where: async () => {
        onWrite();
        state.codes = [];
      },
    }),
    insert: () => ({
      values: async (rows: Array<{ userId: number; codeHash: string }>) => {
        if (state.failInsert) throw new Error("insert failed");
        state.codes.push(...rows);
      },
    }),
  });
  return {
    drizzle: () => ({
      ...makeOps(() => {}),
      transaction: async (work: (tx: unknown) => Promise<unknown>) => {
        const before = [...state.codes];
        try {
          return await work(makeOps(() => {}));
        } catch (error) {
          state.codes = before;
          throw error;
        }
      },
    }),
  };
});

describe("replaceRecoveryCodes", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "mysql://u:p@127.0.0.1:3306/notepad";
    state.codes = [
      { userId: 1, codeHash: "old-a" },
      { userId: 1, codeHash: "old-b" },
    ];
    state.failInsert = false;
    vi.resetModules();
  });

  it("swaps the set when everything works", async () => {
    const { replaceRecoveryCodes } = await import("./db");
    await replaceRecoveryCodes(1, ["new-a", "new-b", "new-c"]);
    expect(state.codes.map(c => c.codeHash)).toEqual([
      "new-a",
      "new-b",
      "new-c",
    ]);
  });

  it("keeps the old codes when the new ones cannot be stored", async () => {
    state.failInsert = true;
    const { replaceRecoveryCodes } = await import("./db");
    await expect(replaceRecoveryCodes(1, ["new-a"])).rejects.toThrow();
    expect(state.codes.map(c => c.codeHash)).toEqual(["old-a", "old-b"]);
  });
});
