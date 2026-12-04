/**
 * The tag list is in alphabetical order, not in character-code order.
 *
 * `loadAvailableTags` ended in a bare `.sort()`, which compares UTF-16 units:
 * every capital letter sorts before every lower-case one, so "Banana" sat above
 * "apple" and "Zebra" above "apple", and a tag with an accent went to the very
 * end. The list is what a person scans to pick a filter.
 */

import { describe, it, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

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

describe("the order of the tag list", () => {
  it("sorts tags alphabetically whatever their case or accents", async () => {
    const key = await getOrCreateEncryptionKey(LOCAL_KEY_ID);
    await saveFolder({
      id: "tagorder-folder",
      name: "Work",
      parentId: null,
      createdAt: 1_000,
      updatedAt: 1_000,
      order: 0,
    });
    await saveNote(
      {
        id: "tagorder-note",
        title: "t",
        content: "text",
        folderId: "tagorder-folder",
        tags: ["Zebra", "apple", "Banana", "école", "cherry"],
        createdAt: 1_000,
        updatedAt: 1_000,
        isEncrypted: false,
        order: 0,
      },
      key,
      { preserveTimestamp: true }
    );

    const view = renderHook(() => useNotes());
    await waitFor(() =>
      expect(view.result.current.availableTags.length).toBe(5)
    );

    expect(view.result.current.availableTags).toEqual([
      "apple",
      "Banana",
      "cherry",
      "école",
      "Zebra",
    ]);
  });
});
