/**
 * Creating a note while a search or tag filter is on.
 *
 * The new note was appended to the list on screen: under a tag badge it carried
 * no tag, and in a search it did not match. A new note ends the view, so the
 * list is the workspace again with the new note in it.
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
let FOLDER = "createview-folder-0";
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;
  run += 1;
  FOLDER = `createview-folder-${run}`;
  localStorage.clear();
});

const note = (id: string, title: string, tags: string[]): Note => ({
  id,
  title,
  content: "text",
  folderId: FOLDER,
  tags,
  createdAt: 1_000,
  updatedAt: 1_000,
  isEncrypted: false,
  order: 0,
});

async function arrange() {
  const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
  await saveFolder({
    id: FOLDER,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });
  const tag = `view-${run}`;
  const word = `needle${run}`;
  const hit = `hit-${run}`;
  const other = `other-${run}`;
  const binned = `binned-${run}`;
  await saveNote(note(hit, `${word} hit`, [tag]), key, {
    preserveTimestamp: true,
  });
  await saveNote(note(other, "something else", []), key, {
    preserveTimestamp: true,
  });
  await saveNote(note(binned, `binned plain ${run}`, []), key, {
    preserveTimestamp: true,
  });
  const view = renderHook(() => useNotes());
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  await act(() => view.result.current.loadAllNotes());
  await act(() => view.result.current.removeNote(binned));
  return { view, tag, word, hit, other, binned };
}

const ids = (view: { result: { current: { notes: Note[] } } }) =>
  view.result.current.notes.map(n => n.id);

describe("creating a note while a view is on", () => {
  it("ends a search and shows the whole workspace", async () => {
    const { view, word, hit, other } = await arrange();
    await act(() => view.result.current.performSearch(word));
    expect(ids(view)).toEqual([hit]);

    let created: Note | undefined;
    await act(async () => {
      created = await view.result.current.createNote(FOLDER);
    });

    expect(ids(view)).toContain(hit);
    expect(ids(view)).toContain(other);
    expect(ids(view)).toContain(created!.id);
  });

  it("ends a tag filter and its badge", async () => {
    const { view, tag, hit, other } = await arrange();
    await act(() => view.result.current.filterByTag(tag));
    expect(ids(view)).toEqual([hit]);

    let created: Note | undefined;
    await act(async () => {
      created = await view.result.current.createNote(FOLDER);
    });

    expect(view.result.current.activeTagFilter).toBeNull();
    expect(ids(view)).toContain(other);
    expect(ids(view)).toContain(created!.id);
  });

  it("just adds the note when no view is on", async () => {
    const { view, hit } = await arrange();
    let created: Note | undefined;
    await act(async () => {
      created = await view.result.current.createNote(FOLDER);
    });
    expect(ids(view)).toContain(hit);
    expect(ids(view)).toContain(created!.id);
  });
});
