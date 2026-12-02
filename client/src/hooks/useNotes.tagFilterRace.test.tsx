/**
 * Ending a tag filter reloads the whole workspace, and that reload is one more
 * answer to "what is the list?". It used to be the one writer of the list that
 * did not take a number: a search made while the reload was still reading, which
 * answered first, was then overwritten by the reload, under a box that still
 * held the search text.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: false }),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        notes: {
          pull: { query: async () => [] },
          push: { mutate: async () => ({ ok: true }) },
        },
      },
    }),
  },
}));

const gate = vi.hoisted(() => ({
  armed: false,
  release: null as null | (() => void),
}));

vi.mock("@/lib/storage", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/storage")>();
  return {
    ...actual,
    // Holds the first read made with a key once armed: that is the reload the
    // tag filter asks for (the tag list's own read passes none).
    getAllNotes: async (key?: CryptoKey) => {
      const all = await actual.getAllNotes(key);
      if (gate.armed && key) {
        gate.armed = false;
        await new Promise<void>(resolve => {
          gate.release = resolve;
        });
      }
      return all;
    },
    searchNotes: async () => [
      {
        id: "search-hit",
        title: "hit",
        content: "",
        folderId: "f",
        tags: [],
        createdAt: 1,
        updatedAt: 1,
        isEncrypted: false,
        order: 0,
      },
    ],
  };
});

import { useNotes } from "./useNotes";
import {
  getOrCreateEncryptionKey,
  LOCAL_KEY_ID,
  saveFolder,
  saveNote,
  type Note,
} from "@/lib/storage";

let run = 0;
let FOLDER = "tfrace-folder-0";
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;
  run += 1;
  FOLDER = `tfrace-folder-${run}`;
  gate.armed = false;
  gate.release = null;
  localStorage.clear();
});

const note = (id: string, tags: string[]): Note => ({
  id,
  title: id,
  content: "text",
  folderId: FOLDER,
  tags,
  createdAt: 1_000,
  updatedAt: 1_000,
  isEncrypted: false,
  order: 0,
});

async function seed() {
  const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
  await saveFolder({
    id: FOLDER,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });
  const tag = `alpha-${run}`;
  await saveNote(note(`a-${run}`, [tag]), key, { preserveTimestamp: true });
  await saveNote(note(`b-${run}`, []), key, { preserveTimestamp: true });
  return { tag, idA: `a-${run}`, idB: `b-${run}` };
}

async function endTheFilterWithItsReloadHeld() {
  const { tag, idA, idB } = await seed();
  const view = renderHook(() => useNotes());
  await waitFor(() => expect(view.result.current.availableTags).toContain(tag));
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  await act(async () => {
    await view.result.current.filterByTag(tag);
  });

  gate.armed = true;
  await act(async () => {
    await view.result.current.removeNote(idA);
  });
  await waitFor(() => expect(gate.release).not.toBeNull());
  await waitFor(() => expect(view.result.current.activeTagFilter).toBeNull());
  return { view, idB };
}

describe("the reload that ends a tag filter", () => {
  it("does not overwrite a search made while it was reading", async () => {
    const { view } = await endTheFilterWithItsReloadHeld();

    await act(async () => {
      await view.result.current.performSearch("hit");
    });
    expect(view.result.current.notes.map(n => n.id)).toEqual(["search-hit"]);

    await act(async () => {
      gate.release!();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(view.result.current.notes.map(n => n.id)).toEqual(["search-hit"]);
  });

  it("still lands when nothing replaced the question", async () => {
    const { view, idB } = await endTheFilterWithItsReloadHeld();

    await act(async () => {
      gate.release!();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(view.result.current.notes.map(n => n.id)).toContain(idB)
    );
  });
});
