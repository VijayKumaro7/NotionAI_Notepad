/**
 * The modal is mounted once and handed whichever note is open, and every call
 * it makes — listing, revoking — takes a moment. What comes back has to be about
 * the note on screen now.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import type { NoteShare } from "@/lib/storage";

const calls = vi.hoisted(() => ({
  listing: new Map<string, (shares: unknown[]) => void>(),
  shares: new Map<string, unknown[]>(),
}));

vi.mock("@/components/CollaboratorsPanel", () => ({
  CollaboratorsPanel: () => null,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/storage", () => ({
  getNoteShares: (noteId: string) =>
    new Promise(resolve => calls.listing.set(noteId, resolve)),
  getShareActivity: async () => [],
  revokeShare: async () => {},
}));

import ShareModal from "./ShareModal";

const share = (id: string, noteId: string): NoteShare => ({
  id,
  noteId,
  shareToken: `token-${id}`,
  permission: "view",
  createdAt: 1,
  isActive: true,
});

const modal = (noteId: string) => (
  <ShareModal
    noteId={noteId}
    noteTitle={noteId}
    noteContent=""
    onClose={() => {}}
  />
);

const settle = () => act(async () => {});

beforeEach(() => {
  calls.listing.clear();
});

describe("ShareModal when the note changes under it", () => {
  it("does not show links listed for a note that is no longer open", async () => {
    const view = render(modal("a"));
    await settle();
    view.rerender(modal("b"));
    await settle();

    await act(async () => {
      calls.listing.get("b")?.([]);
    });
    await act(async () => {
      calls.listing.get("a")?.([share("old", "a")]);
    });

    expect(document.body.textContent).not.toContain("token-old");
  });

  it("offers no link that would only open in this browser", async () => {
    render(modal("a"));
    await settle();
    await act(async () => {
      calls.listing.get("a")?.([]);
    });

    expect(screen.queryByRole("button", { name: /create/i })).toBeNull();
  });
});
