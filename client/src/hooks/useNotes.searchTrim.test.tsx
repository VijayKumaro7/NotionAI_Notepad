/**
 * A search ignores the whitespace around the query.
 *
 * `NotesApp` records `searchQuery.trim()` as the question on screen but handed
 * the untrimmed text to `performSearch`, so a trailing space (a pasted word, a
 * word typed then a space before Enter) searched for "meeting " and missed a
 * note where "meeting" ends a line or the note.
 */

import { describe, it, expect, vi } from "vitest";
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
} from "@/lib/storage";

describe("searching with whitespace around the query", () => {
  it("finds a note whose text ends with the word", async () => {
    const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
    await saveFolder({
      id: "trim-folder",
      name: "Work",
      parentId: null,
      createdAt: 1_000,
      updatedAt: 1_000,
      order: 0,
    });
    await saveNote(
      {
        id: "trim-note",
        title: "Plan",
        content: "agenda for the meeting",
        folderId: "trim-folder",
        tags: [],
        createdAt: 1_000,
        updatedAt: 1_000,
        isEncrypted: false,
        order: 0,
      },
      key,
      { preserveTimestamp: true }
    );

    const view = renderHook(() => useNotes());
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));

    await act(async () => {
      await view.result.current.performSearch("meeting  ");
    });

    expect(view.result.current.notes.map(n => n.id)).toEqual(["trim-note"]);
  });
});
