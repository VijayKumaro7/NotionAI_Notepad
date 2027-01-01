/** A touch screen cannot hover, so row actions are there without it. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Sidebar } from "./Sidebar";
import type { Folder, Note } from "@/lib/storage";

const folder: Folder = {
  id: "a",
  name: "Alpha",
  parentId: null,
  createdAt: 1,
  updatedAt: 1,
  order: 0,
};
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

function props() {
  return {
    folders: [folder],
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

const realMatchMedia = window.matchMedia;

function stubHover(canHover: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query === "(hover: hover)" ? canHover : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

describe("row actions without hover", () => {
  it("shows a note's and a folder's actions at once on a touch screen", async () => {
    stubHover(false);
    render(<Sidebar {...props()} />);

    expect(
      await screen.findByRole("button", { name: "Move Plan to a folder" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete Plan" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Move folder Alpha" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "New note in Alpha" })
    ).toBeTruthy();
  });

  it("keeps them behind hover or focus where a pointer can hover", async () => {
    stubHover(true);
    render(<Sidebar {...props()} />);

    await screen.findByText("Plan");
    expect(screen.queryByRole("button", { name: "Delete Plan" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Move folder Alpha" })
    ).toBeNull();
  });
});
