/**
 * A code still being checked must not be cancellable in a way that silently
 * swallows its own reply.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Login from "./Login";

vi.mock("wouter", () => ({ useLocation: () => ["/login", vi.fn()] }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/EmailSignInForm", () => ({
  EmailSignInForm: () => null,
}));
vi.mock("@/components/NoServerNotice", () => ({
  NoServerNotice: () => null,
}));

const state = vi.hoisted(() => ({
  verifyPending: false,
  cancelPending: false,
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      auth: { loginState: { invalidate: vi.fn() } },
    }),
    auth: {
      loginState: {
        useQuery: () => ({
          data: { status: "pending_2fa", name: "Ada" },
          isLoading: false,
          isError: false,
        }),
      },
      twoFactor: {
        verifyLogin: {
          useMutation: () => ({
            isPending: state.verifyPending,
            mutateAsync: vi.fn(() => new Promise(() => {})),
          }),
        },
      },
      logout: {
        useMutation: () => ({
          isPending: state.cancelPending,
          mutateAsync: vi.fn(() => new Promise(() => {})),
        }),
      },
    },
  },
}));

afterEach(() => {
  cleanup();
  state.verifyPending = false;
  state.cancelPending = false;
});

const cancelButton = () =>
  screen.getByRole("button", {
    name: /cancel and sign in as someone else/i,
  }) as HTMLButtonElement;

describe("the 2FA screen's Cancel button", () => {
  it("is enabled while nothing is in flight", () => {
    render(<Login />);

    expect(cancelButton().disabled).toBe(false);
  });

  it("is disabled while a code is still being verified", () => {
    state.verifyPending = true;
    render(<Login />);

    expect(cancelButton().disabled).toBe(true);
  });
});
