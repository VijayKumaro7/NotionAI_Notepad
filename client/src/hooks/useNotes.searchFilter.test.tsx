/**
 * A search and a tag filter are two answers to "which notes are on screen", and
 * the sidebar says which one is active. They used to be set independently:
 * searching with a tag filter on showed notes without that tag under a badge
 * naming it, and emptying the box then brought the whole workspace back under
 * the same badge. Whichever is asked for last is the one in force.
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

import { useNotes } from "./useNotes";
import {
  getOrCreateEncryptionKey,
  LOCAL_KEY_ID,
  saveFolder,
  saveNote,
  type Note,
} from "@/lib/storage";

let run = 0;
let FOLDER = "searchfilter-folder-0";
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;
  run += 1;
  FOLDER = `searchfilter-folder-${run}`;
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
  const tag = `work-${run}`;
  const tagged = `tagged-${run}`;
  const plain = `plain-${run}`;
  await saveNote(note(tagged, [tag]), key, { preserveTimestamp: true });
  await saveNote(note(plain, []), key, { preserveTimestamp: true });
  return { tag, tagged, plain };
}

describe("a search while a tag filter is on", () => {
  it("ends the filter, so the badge does not describe the results", async () => {
    const { tag, plain } = await seed();
    const view = renderHook(() => useNotes());
    await waitFor(() =>
      expect(view.result.current.availableTags).toContain(tag)
    );

    await act(async () => {
      await view.result.current.filterByTag(tag);
    });
    expect(view.result.current.activeTagFilter).toBe(tag);

    await act(async () => {
      await view.result.current.performSearch(plain);
    });

    expect(view.result.current.notes.map(n => n.id)).toEqual([plain]);
    expect(view.result.current.activeTagFilter).toBeNull();
  });
});

describe("loading the whole workspace while a tag filter is on", () => {
  it("ends the filter, so the badge does not describe the list", async () => {
    const { tag, tagged, plain } = await seed();
    const view = renderHook(() => useNotes());
    await waitFor(() =>
      expect(view.result.current.availableTags).toContain(tag)
    );

    await act(async () => {
      await view.result.current.filterByTag(tag);
    });
    expect(view.result.current.notes.map(n => n.id)).toEqual([tagged]);

    await act(async () => {
      await view.result.current.loadAllNotes();
    });

    // The store is shared by the file, so only this test's notes are compared.
    expect(
      view.result.current.notes
        .map(n => n.id)
        .filter(id => id.endsWith(`-${run}`))
        .sort()
    ).toEqual([plain, tagged].sort());
    expect(view.result.current.activeTagFilter).toBeNull();
  });
});
