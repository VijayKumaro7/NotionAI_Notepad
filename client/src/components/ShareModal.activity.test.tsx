/**
 * After a link is created or revoked the modal re-reads the sharing activity.
 * That read is a convenience: the link was already made or revoked by then, so
 * a failure of the read must not be reported as a failure of the action, and a
 * reply for a note that is no longer open must not land in the new note's log.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import type { NoteShare, ShareActivity } from "@/lib/storage";

const state = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  activity: new Map<string, () => Promise<unknown[]>>(),
  activityCalls: 0,
}));

vi.mock("@/components/CollaboratorsPanel", () => ({
  CollaboratorsPanel: () => null,
}));
vi.mock("sonner", () => ({
  toast: { success: state.toastSuccess, error: state.toastError },
}));
vi.mock("@/lib/storage", () => ({
  getNoteShares: async (noteId: string) =>
    noteId === "a"
      ? [
          {
            id: "s1",
            noteId: "a",
            shareToken: "token-s1",
            permission: "view",
            createdAt: 1,
            isActive: true,
          },
        ]
      : [],
  getShareActivity: (noteId: string) => {
    state.activityCalls++;
    return (
      state.activity.get(`${noteId}:${state.activityCalls}`)?.() ??
      state.activity.get(noteId)?.() ??
      Promise.resolve([])
    );
  },
  createNoteShare: async (noteId: string) => ({
    id: "made",
    noteId,
    shareToken: "token-made",
    permission: "view",
    createdAt: 1,
    isActive: true,
  }),
  revokeShare: async () => {},
}));

import ShareModal from "./ShareModal";

const modal = (noteId: string) => (
  <ShareModal
    noteId={noteId}
    noteTitle={noteId}
    noteContent=""
    onClose={() => {}}
  />
);
const settle = () => act(async () => {});
const entry = (noteId: string): ShareActivity => ({
  id: `log-${noteId}`,
  noteId,
  shareId: "s1",
  type: "created",
  createdAt: 1,
});

beforeEach(() => {
  state.toastSuccess.mockClear();
  state.toastError.mockClear();
  state.activity.clear();
  state.activityCalls = 0;
});

describe("ShareModal when the activity read fails after an action", () => {
  it("still says the link was revoked", async () => {
    render(modal("a"));
    await settle();
    const callsBefore = state.activityCalls;
    state.activity.set(`a:${callsBefore + 1}`, () =>
      Promise.reject(new Error("read failed"))
    );

    fireEvent.click(screen.getByRole("button", { name: /revoke/i }));
    await settle();

    expect(state.toastSuccess).toHaveBeenCalledWith("Share link revoked");
    expect(state.toastError).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("token-s1");
  });

  it("still says the link was created", async () => {
    render(modal("a"));
    await settle();
    const callsBefore = state.activityCalls;
    state.activity.set(`a:${callsBefore + 1}`, () =>
      Promise.reject(new Error("read failed"))
    );

    fireEvent.click(screen.getByRole("button", { name: /create/i }));
    await settle();

    expect(state.toastSuccess).toHaveBeenCalledWith("Share link created");
    expect(state.toastError).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("token-made");
  });
});

describe("ShareModal when the note changes during the activity read", () => {
  it("does not put the old note's activity in the new note's log", async () => {
    let land!: (log: unknown[]) => void;
    const view = render(modal("a"));
    await settle();
    const callsBefore = state.activityCalls;
    state.activity.set(
      `a:${callsBefore + 1}`,
      () => new Promise<unknown[]>(resolve => (land = resolve))
    );

    fireEvent.click(screen.getByRole("button", { name: /revoke/i }));
    await settle();

    view.rerender(modal("b"));
    await settle();
    await act(async () => {
      land([entry("a")]);
    });

    expect(document.body.textContent).not.toContain("Link created");
  });
});
