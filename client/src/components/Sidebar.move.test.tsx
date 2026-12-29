/** Filing a note into another folder without dragging it. */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

// One object, so the hook's functions keep their identity across renders.
const dragDrop = vi.hoisted(() => ({
  reorderNotesInFolder: vi.fn(),
  moveNoteToNewFolder: vi.fn(async () => undefined),
  moveFolder: vi.fn(),
}));
const moveNoteToNewFolder = dragDrop.moveNoteToNewFolder;
vi.mock("@/hooks/useDragDrop", () => ({ useDragDrop: () => dragDrop }));

import { Sidebar } from "./Sidebar";
import type { Folder, Note } from "@/lib/storage";

const folder = (id: string, name: string, order: number, parentId = null) =>
  ({ id, name, parentId, createdAt: 1, updatedAt: 1, order }) as Folder;

function props() {
  const note: Note = {
    id: "n1",
    title: "Plan",
    content: "",
    folderId: "a",
    tags: [],
    createdAt: 1,
    updatedAt: 1,
    isEncrypted: false,
    order: 0,
  };
  return {
    folders: [folder("a", "Alpha", 0), folder("b", "Beta", 1)],
    notes: [note],
    currentNote: null,
    encryptionKey: null,
    onSelectNote: vi.fn(),
    onCreateNote: vi.fn(),
    onCreateFolder: vi.fn(),
    onDeleteNote: vi.fn(),
    onDeleteFolder: vi.fn(),
    onUpdateFolder: vi.fn(),
    onNotesChange: vi.fn(),
    onFoldersChange: vi.fn(),
  };
}

/** Row actions show on hover, as they do for the delete button. */
async function openMoveList() {
  const row = (await screen.findByText("Plan")).closest('[draggable="true"]')!;
  fireEvent.mouseEnter(row);
  fireEvent.click(
    screen.getByRole("button", { name: "Move Plan to a folder" })
  );
}

beforeEach(() => {
  localStorage.clear();
  moveNoteToNewFolder.mockClear();
});

describe("move to folder", () => {
  it("files the note into the folder picked, at the end", async () => {
    render(<Sidebar {...props()} />);

    await openMoveList();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Move Plan to folder" }),
      {
        target: { value: "b" },
      }
    );

    await vi.waitFor(() =>
      expect(moveNoteToNewFolder).toHaveBeenCalledWith("n1", "b", 0)
    );
  });

  it("does nothing when the note's own folder is picked", async () => {
    render(<Sidebar {...props()} />);

    await openMoveList();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Move Plan to folder" }),
      {
        target: { value: "a" },
      }
    );

    expect(moveNoteToNewFolder).not.toHaveBeenCalled();
  });

  it("closes the list on Escape", async () => {
    render(<Sidebar {...props()} />);

    await openMoveList();
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Move Plan to folder" }),
      {
        key: "Escape",
      }
    );

    expect(
      screen.queryByRole("combobox", { name: "Move Plan to folder" })
    ).toBeNull();
  });
});
