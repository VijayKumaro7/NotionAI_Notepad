import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Accepting an invitation spends it and adds the collaborator. As two calls, a
 * failed second one left an invitation that was gone and access never given.
 * The stand-in transaction restores its rows when the work throws.
 */
const state = vi.hoisted(() => ({
  invitations: [] as number[],
  collaborators: [] as number[],
  failInsert: false,
}));

vi.mock("drizzle-orm/mysql2", () => {
  const makeOps = () => ({
    delete: () => ({
      where: async () => {
        const had = state.invitations.length;
        state.invitations = [];
        return [{ affectedRows: had }];
      },
    }),
    insert: () => ({
      values: (row: { userId: number }) => ({
        onDuplicateKeyUpdate: async () => {
          if (state.failInsert) throw new Error("insert failed");
          state.collaborators.push(row.userId);
        },
      }),
    }),
  });
  return {
    drizzle: () => ({
      ...makeOps(),
      transaction: async (work: (tx: unknown) => Promise<unknown>) => {
        const before = {
          invitations: [...state.invitations],
          collaborators: [...state.collaborators],
        };
        try {
          return await work(makeOps());
        } catch (error) {
          state.invitations = before.invitations;
          state.collaborators = before.collaborators;
          throw error;
        }
      },
    }),
  };
});

const collaborator = {
  noteId: 10,
  userId: 4,
  role: "editor" as const,
  invitedBy: 1,
};

describe("acceptInvitation (db)", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "mysql://u:p@127.0.0.1:3306/notepad";
    state.invitations = [5];
    state.collaborators = [];
    state.failInsert = false;
    vi.resetModules();
  });

  it("spends the invitation and adds the collaborator", async () => {
    const { acceptInvitation } = await import("./db");
    expect(await acceptInvitation(5, collaborator)).toBe(true);
    expect(state.invitations).toEqual([]);
    expect(state.collaborators).toEqual([4]);
  });

  it("keeps the invitation when the collaborator cannot be added", async () => {
    state.failInsert = true;
    const { acceptInvitation } = await import("./db");
    await expect(acceptInvitation(5, collaborator)).rejects.toThrow();
    expect(state.invitations).toEqual([5]);
    expect(state.collaborators).toEqual([]);
  });

  it("adds nobody when another response already spent it", async () => {
    state.invitations = [];
    const { acceptInvitation } = await import("./db");
    expect(await acceptInvitation(5, collaborator)).toBe(false);
    expect(state.collaborators).toEqual([]);
  });
});
