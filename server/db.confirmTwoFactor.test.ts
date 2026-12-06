import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Turning two-step verification on confirms the secret and stores the recovery
 * codes. As two statements, a failed insert left two-step on with no codes
 * shown. The stand-in transaction restores its rows when the work throws.
 */
const state = vi.hoisted(() => ({
  confirmedAt: null as Date | null,
  codes: [] as string[],
  failInsert: false,
}));

vi.mock("drizzle-orm/mysql2", () => {
  const makeOps = () => ({
    update: () => ({
      set: (values: { confirmedAt: Date }) => ({
        where: async () => {
          state.confirmedAt = values.confirmedAt;
        },
      }),
    }),
    delete: () => ({
      where: async () => {
        state.codes = [];
      },
    }),
    insert: () => ({
      values: async (rows: Array<{ codeHash: string }>) => {
        if (state.failInsert) throw new Error("insert failed");
        state.codes.push(...rows.map(r => r.codeHash));
      },
    }),
  });
  return {
    drizzle: () => ({
      ...makeOps(),
      transaction: async (work: (tx: unknown) => Promise<unknown>) => {
        const before = {
          confirmedAt: state.confirmedAt,
          codes: [...state.codes],
        };
        try {
          return await work(makeOps());
        } catch (error) {
          state.confirmedAt = before.confirmedAt;
          state.codes = before.codes;
          throw error;
        }
      },
    }),
  };
});

describe("confirmTwoFactor", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "mysql://u:p@127.0.0.1:3306/notepad";
    state.confirmedAt = null;
    state.codes = [];
    state.failInsert = false;
    vi.resetModules();
  });

  it("switches two-step on and stores the codes together", async () => {
    const { confirmTwoFactor } = await import("./db");
    await confirmTwoFactor(1, 7, ["a", "b"]);
    expect(state.confirmedAt).not.toBeNull();
    expect(state.codes).toEqual(["a", "b"]);
  });

  it("stays off when the codes cannot be stored", async () => {
    state.failInsert = true;
    const { confirmTwoFactor } = await import("./db");
    await expect(confirmTwoFactor(1, 7, ["a"])).rejects.toThrow();
    expect(state.confirmedAt).toBeNull();
    expect(state.codes).toEqual([]);
  });
});
