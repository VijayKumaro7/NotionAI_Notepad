/** A touch screen cannot hover, so row actions are there without it. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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

// A real one notifies its listeners when the answer changes, the way a
// docked-or-not 2-in-1 changes it without a reload.
let hoverListeners: (() => void)[] = [];
let hoverMatches = true;

function stubHover(canHover: boolean) {
  hoverListeners = [];
  hoverMatches = canHover;
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query === "(hover: hover)" ? hoverMatches : false;
    },
    media: query,
    addEventListener: (_event: string, listener: () => void) => {
      if (query === "(hover: hover)") hoverListeners.push(listener);
    },
    removeEventListener: (_event: string, listener: () => void) => {
      hoverListeners = hoverListeners.filter(l => l !== listener);
    },
  })) as unknown as typeof window.matchMedia;
}

function changeHover(canHover: boolean) {
  hoverMatches = canHover;
  for (const listener of hoverListeners) listener();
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

  it("follows hover capability changing without a remount, docking or undocking", async () => {
    stubHover(true);
    render(<Sidebar {...props()} />);
    await screen.findByText("Plan");
    expect(screen.queryByRole("button", { name: "Delete Plan" })).toBeNull();

    // Undocked: the pointer is gone, so the actions must appear on their own.
    changeHover(false);
    expect(
      await screen.findByRole("button", { name: "Delete Plan" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Move folder Alpha" })
    ).toBeTruthy();

    // Docked again: a pointer is back, so they go back to hover or focus.
    changeHover(true);
    await vi.waitFor(() =>
      expect(screen.queryByRole("button", { name: "Delete Plan" })).toBeNull()
    );
  });

  it("makes them finger-sized on a touch screen and small with a pointer", async () => {
    stubHover(false);
    const touch = render(<Sidebar {...props()} />);
    const big = await touch.findByRole("button", { name: "Delete Plan" });
    expect(big.className).toContain("h-8");
    expect(
      touch.getByRole("button", { name: "Delete folder Alpha" }).className
    ).toContain("h-8");
    touch.unmount();

    stubHover(true);
    const pointer = render(<Sidebar {...props()} />);
    const row = (await pointer.findByText("Plan")).closest("[draggable]")!;
    fireEvent.mouseEnter(row);
    expect(
      pointer.getByRole("button", { name: "Delete Plan" }).className
    ).toContain("h-5");
  });
});
