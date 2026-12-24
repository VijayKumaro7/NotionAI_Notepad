/**
 * The password-changed email says "reset your password now" and links to
 * `/forgot-password`. That route did not exist, so the one person who most
 * needed the page got a 404. The form can now open on the reset step.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { EmailSignInForm } from "./EmailSignInForm";

type Opts = { onSuccess?: (r: never) => unknown };

const state = vi.hoisted(() => ({
  opts: {} as Record<string, Opts>,
}));

vi.mock("@/lib/trpc", () => {
  const mutation = (name: string) => ({
    useMutation: (opts: unknown) => {
      state.opts[name] = opts as never;
      return { isPending: false, mutate: vi.fn() };
    },
  });
  return {
    trpc: {
      auth: {
        methods: {
          useQuery: () => ({
            data: { email: true, google: false, recaptchaSiteKey: null },
          }),
        },
        email: {
          signIn: mutation("signIn"),
          register: mutation("register"),
          requestPasswordReset: mutation("forgot"),
        },
      },
    },
  };
});

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(() => cleanup());

describe("EmailSignInForm", () => {
  it("opens on sign in by default", () => {
    render(<EmailSignInForm />);
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Send a reset link" })
    ).toBeNull();
  });

  it("opens on the reset step when asked to, with no password field", () => {
    render(<EmailSignInForm initialMode="forgot" />);
    expect(
      screen.getByRole("button", { name: "Send a reset link" })
    ).toBeTruthy();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
    // And the way back is still there.
    expect(
      screen.getByRole("button", { name: /back to sign in/i })
    ).toBeTruthy();
  });

  it("does not show a reset-link notice under the sign-in form switched to while it was in flight", async () => {
    render(<EmailSignInForm initialMode="forgot" />);

    fireEvent.change(screen.getByPlaceholderText("you@example.com"), {
      target: { value: "person@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send a reset link" }));

    // Reconsider before the (slow) reply lands, and go back to sign in.
    fireEvent.click(screen.getByRole("button", { name: /back to sign in/i }));
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();

    // The reset request's reply arrives late, after the form moved on.
    await act(async () => {
      await state.opts.forgot.onSuccess!({
        message: "If that email has an account, a reset link is on the way.",
      } as never);
    });

    expect(screen.queryByText(/reset link is on the way/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });
});
