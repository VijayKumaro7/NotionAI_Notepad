/**
 * Dropping a note onto another row in the same folder has to leave it where the
 * line showed. The target index is counted with the dragged note still in the
 * list, and the reorder removes it before inserting, so a note dragged down
 * landed one place past the line.
 */

import { describe, it, expect, vi } from "vitest";
import {
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { Folder, Note } from "@/lib/storage";

vi.mock("@/lib/storage", () => ({
  saveNote: vi.fn(async () => {}),
  saveFolder: vi.fn(async () => {}),
}));

import { Sidebar } from "./Sidebar";

const dataTransfer = () =>
  ({
    setData: vi.fn(),
    effectAllowed: "",
    dropEffect: "",
  }) as unknown as DataTransfer;

const folder: Folder = {
  id: "f1",
  name: "Work",
  parentId: null,
  createdAt: 1,
  updatedAt: 1,
  order: 0,
};
const note = (id: string, order: number): Note => ({
  id,
  title: `Note ${id}`,
  content: "",
  folderId: "f1",
  tags: [],
  createdAt: 1,
  updatedAt: 1,
  isEncrypted: false,
  order,
});

async function drop(
  dragged: string,
  target: string,
  side: "before" | "after"
): Promise<string[]> {
  localStorage.clear();
  const onNotesChange = vi.fn();
  render(
    <Sidebar
      folders={[folder]}
      notes={[note("A", 0), note("B", 1), note("C", 2)]}
      currentNote={null}
      encryptionKey={null}
      onSelectNote={vi.fn()}
      onCreateNote={vi.fn()}
      onCreateFolder={vi.fn()}
      onDeleteNote={vi.fn()}
      onDeleteFolder={vi.fn()}
      onUpdateFolder={vi.fn()}
      onNotesChange={onNotesChange}
      onFoldersChange={vi.fn()}
    />
  );
  const row = (id: string) =>
    screen.getByText(`Note ${id}`).closest('[draggable="true"]') as Element;

  fireEvent.dragStart(row(dragged), { dataTransfer: dataTransfer() });
  // jsdom lays nothing out, so the row's midpoint is 0: above it is "before".
  // It has no DragEvent either, so the coordinate is set on the event itself.
  const over = createEvent.dragOver(row(target), {
    dataTransfer: dataTransfer(),
  });
  Object.defineProperty(over, "clientY", {
    value: side === "before" ? -1 : 1,
  });
  fireEvent(row(target), over);
  fireEvent.drop(row(target), { dataTransfer: dataTransfer() });

  await waitFor(() => expect(onNotesChange).toHaveBeenCalled());
  const after: Note[] = onNotesChange.mock.calls[0][0];
  return [...after].sort((a, b) => a.order - b.order).map(n => n.id);
}

describe("dropping a note on another row of the same folder", () => {
  it("down, after the target", async () => {
    expect(await drop("A", "B", "after")).toEqual(["B", "A", "C"]);
  });

  it("down, before the target", async () => {
    expect(await drop("A", "C", "before")).toEqual(["B", "A", "C"]);
  });

  it("up, before the target", async () => {
    expect(await drop("C", "A", "before")).toEqual(["C", "A", "B"]);
  });

  it("up, after the target", async () => {
    expect(await drop("C", "A", "after")).toEqual(["A", "C", "B"]);
  });

  it("to the very end", async () => {
    expect(await drop("A", "C", "after")).toEqual(["B", "C", "A"]);
  });
});
