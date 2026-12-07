import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Three helpers write two tables as two statements. The stand-in database
 * records every statement per table and rolls a transaction back when its work
 * throws, so a second statement that fails shows whether the first survived.
 */
const state = vi.hoisted(() => ({
  log: [] as string[],
  failOn: "" as string,
}));

vi.mock("drizzle-orm/mysql2", async () => {
  const { getTableName } = await import("drizzle-orm");
  const name = (t: unknown) => getTableName(t as never);
  const run = (op: string, table: unknown) => {
    const key = `${op}:${name(table)}`;
    if (state.failOn === key) throw new Error(`${key} failed`);
    state.log.push(key);
  };
  const makeOps = () => ({
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => [{ id: 1 }] }) }),
    }),
    delete: (table: unknown) => ({
      where: async () => run("delete", table),
    }),
    insert: (table: unknown) => ({
      values: async () => run("insert", table),
    }),
    update: (table: unknown) => ({
      set: () => ({ where: async () => run("update", table) }),
    }),
  });
  return {
    drizzle: () => ({
      ...makeOps(),
      transaction: async (work: (tx: unknown) => Promise<unknown>) => {
        const before = [...state.log];
        try {
          return await work(makeOps());
        } catch (error) {
          state.log = before;
          throw error;
        }
      },
    }),
  };
});

describe("paired writes land together", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "mysql://u:p@127.0.0.1:3306/notepad";
    state.log = [];
    state.failOn = "";
    vi.resetModules();
  });

  it("appendChatMessages: the turns and the conversation's timestamp", async () => {
    const { appendChatMessages } = await import("./db");
    await appendChatMessages(1, [{ role: "user", content: "hi" }]);
    expect(state.log).toEqual([
      "insert:chatMessages",
      "update:chatConversations",
    ]);
  });

  it("appendChatMessages: no turns are kept when the timestamp cannot be written", async () => {
    state.failOn = "update:chatConversations";
    const { appendChatMessages } = await import("./db");
    await expect(
      appendChatMessages(1, [{ role: "user", content: "hi" }])
    ).rejects.toThrow();
    expect(state.log).toEqual([]);
  });

  it("deleteChatConversation: the transcript is not left without its conversation row", async () => {
    state.failOn = "delete:chatConversations";
    const { deleteChatConversation } = await import("./db");
    await expect(deleteChatConversation(1, 1)).rejects.toThrow();
    expect(state.log).toEqual([]);
  });

  it("deleteChatConversation: removes both when nothing fails", async () => {
    const { deleteChatConversation } = await import("./db");
    expect(await deleteChatConversation(1, 1)).toBe(true);
    expect(state.log).toEqual([
      "delete:chatMessages",
      "delete:chatConversations",
    ]);
  });

  it("disableTwoFactor: stays on, with its codes, when the codes cannot be removed", async () => {
    state.failOn = "delete:twoFactorRecoveryCodes";
    const { disableTwoFactor } = await import("./db");
    await expect(disableTwoFactor(1)).rejects.toThrow();
    expect(state.log).toEqual([]);
  });

  it("disableTwoFactor: removes the secret and the codes", async () => {
    const { disableTwoFactor } = await import("./db");
    await disableTwoFactor(1);
    expect(state.log).toHaveLength(2);
  });
});
