/**
 * An edit to a note opened through a local share link is saved 1.5s after the
 * last keystroke. Leaving the page inside that window must not lose it.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

const state = vi.hoisted(() => ({
  saveNote: vi.fn(async (_note: unknown, _key: unknown) => {}),
}));

vi.mock("wouter", () => ({
  useParams: () => ({ shareToken: "tok" }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ isAuthenticated: false, loading: false }),
}));
const declined = {
  data: undefined,
  isSuccess: false,
  isError: true,
  isLoading: false,
};
vi.mock("@/lib/trpc", () => ({
  trpc: {
    collaboration: {
      byLink: { useQuery: () => declined },
      document: { useQuery: () => declined },
    },
  },
}));
vi.mock("@/hooks/useCollaboration", () => ({
  useCollaboration: () => ({
    text: "",
    setText: vi.fn(),
    isConnected: false,
    presenceUsers: [],
    cursors: [],
    sendCursorUpdate: vi.fn(),
    selfUserId: null,
  }),
}));
vi.mock("@/lib/storage", () => ({
  LOCAL_KEY_ID: "local",
  getShareByToken: async () => ({
    id: "s1",
    noteId: "n1",
    permission: "edit",
  }),
  recordShareView: async () => {},
  getOrCreateEncryptionKey: async () => ({}),
  getNote: async () => ({ id: "n1", title: "T", content: "first" }),
  getShareComments: async () => [],
  addComment: async () => ({}),
  saveNote: state.saveNote,
}));

import SharedNoteView from "./SharedNoteView";

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });

beforeEach(() => state.saveNote.mockClear());

describe("SharedNoteView local edits", () => {
  it("saves an edit when the page is left before the debounce fires", async () => {
    const view = render(<SharedNoteView />);
    await settle();

    fireEvent.change(screen.getByLabelText("Shared note editor"), {
      target: { value: "first, then more" },
    });
    view.unmount();
    await settle();

    expect(state.saveNote).toHaveBeenCalledTimes(1);
    expect(
      (state.saveNote.mock.calls[0][0] as { content: string }).content
    ).toBe("first, then more");
  });

  it("writes nothing on leaving when nothing was edited", async () => {
    const view = render(<SharedNoteView />);
    await settle();
    view.unmount();
    await settle();

    expect(state.saveNote).not.toHaveBeenCalled();
  });
});
