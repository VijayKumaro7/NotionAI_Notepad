/**
 * A sync that changes something refreshes the list, and the list on screen may
 * be a search result or one tag's notes rather than the whole workspace.
 * `runSync` re-read every note regardless, so a search or filter that was on
 * quietly turned into the whole workspace under the same search text or badge
 * the next time a sync pulled anything in.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const env = vi.hoisted(() => ({
  authed: false,
  remote: [] as unknown[],
}));

vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: env.authed }),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      client: {
        notes: {
          pull: { query: async () => env.remote },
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
import { encryptNotePayload } from "@/lib/syncService";

let run = 0;
let FOLDER = "syncview-folder-0";
let sharedIdb: IDBFactory | undefined;

beforeEach(() => {
  if (sharedIdb) globalThis.indexedDB = sharedIdb;
  else sharedIdb = globalThis.indexedDB;
  run += 1;
  FOLDER = `syncview-folder-${run}`;
  env.authed = false;
  env.remote = [];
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

async function arrange() {
  const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
  const tag = `view-${run}`;
  const mine = `mine-${run}`;
  const incoming = `incoming-${run}`;
  await saveFolder({
    id: FOLDER,
    name: "Work",
    parentId: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    order: 0,
  });
  await saveNote(note(mine, [tag]), key, { preserveTimestamp: true });

  env.authed = true;
  const view = renderHook(() => useNotes());
  await waitFor(() =>
    expect(view.result.current.sync.lastSyncedAt).not.toBeNull()
  );

  // From another device, after the view was chosen.
  const remoteNote = note(incoming, []);
  env.remote = [
    {
      clientId: remoteNote.id,
      payload: await encryptNotePayload(remoteNote, key),
      deleted: false,
      serverUpdatedAt: remoteNote.updatedAt,
    },
  ];
  return { view, tag, mine, incoming };
}

const ids = (view: { result: { current: { notes: Note[] } } }) =>
  view.result.current.notes.map(n => n.id);

describe("a sync that pulls a note in while a view is on", () => {
  it("keeps the tag filter's notes, not the whole workspace", async () => {
    const { view, tag, mine, incoming } = await arrange();

    await act(async () => {
      await view.result.current.filterByTag(tag);
    });
    expect(ids(view)).toEqual([mine]);

    await act(async () => {
      await view.result.current.syncNow();
    });

    expect(view.result.current.activeTagFilter).toBe(tag);
    expect(ids(view)).toContain(mine);
    expect(ids(view)).not.toContain(incoming);
  });

  it("keeps the search results, not the whole workspace", async () => {
    const { view, mine, incoming } = await arrange();

    await act(async () => {
      await view.result.current.performSearch(mine);
    });
    expect(ids(view)).toEqual([mine]);

    await act(async () => {
      await view.result.current.syncNow();
    });

    expect(ids(view)).toContain(mine);
    expect(ids(view)).not.toContain(incoming);
  });

  it("still shows the whole workspace when no view is on", async () => {
    const { view, mine, incoming } = await arrange();

    await act(async () => {
      await view.result.current.syncNow();
    });

    expect(ids(view)).toContain(mine);
    expect(ids(view)).toContain(incoming);
  });
});
