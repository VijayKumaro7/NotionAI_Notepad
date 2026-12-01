/**
 * A drop writes to the local store before the screen is told. When that write
 * fails (quota, IndexedDB unavailable) the drop used to throw out of the drop
 * handler as an unhandled rejection: nothing on screen said the move had not
 * happened, and the console was the only place that knew.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Folder, Note } from "@/lib/storage";

const state = vi.hoisted(() => ({
  toastError: vi.fn(),
  fail: true,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: state.toastError },
}));
vi.mock("@/lib/storage", () => ({
  saveNote: vi.fn(async () => {
    if (state.fail) throw new Error("QuotaExceededError");
  }),
  saveFolder: vi.fn(async () => {
    if (state.fail) throw new Error("QuotaExceededError");
  }),
}));

import { useDragDrop } from "./useDragDrop";

const note = (id: string, folderId: string, order: number): Note => ({
  id,
  title: id,
  content: "",
  folderId,
  tags: [],
  createdAt: 1,
  updatedAt: 1,
  isEncrypted: false,
  order,
});
const folder = (id: string, order: number): Folder => ({
  id,
  name: id,
  parentId: null,
  createdAt: 1,
  updatedAt: 1,
  order,
});

function setup() {
  const onNotesChange = vi.fn();
  const onFoldersChange = vi.fn();
  const { result } = renderHook(() =>
    useDragDrop({
      notes: [note("a", "f1", 0), note("b", "f1", 1)],
      folders: [folder("f1", 0), folder("f2", 1)],
      encryptionKey: null,
      onNotesChange,
      onFoldersChange,
    })
  );
  return { result, onNotesChange, onFoldersChange };
}

beforeEach(() => {
  state.fail = true;
  state.toastError.mockClear();
});

describe("a drop whose write fails", () => {
  it("reports it and leaves the screen's notes alone when moving a note", async () => {
    const { result, onNotesChange } = setup();
    await expect(
      result.current.moveNoteToNewFolder("a", "f2", 0)
    ).resolves.toBeUndefined();
    expect(state.toastError).toHaveBeenCalledTimes(1);
    expect(onNotesChange).not.toHaveBeenCalled();
  });

  it("reports it when reordering within a folder", async () => {
    const { result, onNotesChange } = setup();
    await expect(
      result.current.reorderNotesInFolder("f1", 0, 1)
    ).resolves.toBeUndefined();
    expect(state.toastError).toHaveBeenCalledTimes(1);
    expect(onNotesChange).not.toHaveBeenCalled();
  });

  it("reports it when moving a folder", async () => {
    const { result, onFoldersChange } = setup();
    await expect(
      result.current.moveFolder("f1", "f2", 0)
    ).resolves.toBeUndefined();
    expect(state.toastError).toHaveBeenCalledTimes(1);
    expect(onFoldersChange).not.toHaveBeenCalled();
  });

  it("says nothing and updates the screen when the write lands", async () => {
    state.fail = false;
    const { result, onNotesChange } = setup();
    await result.current.moveNoteToNewFolder("a", "f2", 0);
    expect(state.toastError).not.toHaveBeenCalled();
    expect(onNotesChange).toHaveBeenCalledTimes(1);
  });
});
