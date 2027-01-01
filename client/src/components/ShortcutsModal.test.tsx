/** The footer tip uses formatKeys, so non-Mac shows Ctrl. */

import { afterEach, describe, expect, it } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import ShortcutsModal from "./ShortcutsModal";

const setPlatform = (platform: string) => {
  Object.defineProperty(navigator, "platform", {
    value: platform,
    configurable: true,
  });
};

const realPlatform = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  "platform"
);

afterEach(() => {
  cleanup();
  if (realPlatform) {
    Object.defineProperty(navigator, "platform", realPlatform);
  }
});

describe("the footer's open-this-help tip", () => {
  // The footer's <kbd> is the only one; queried from body because of the
  // portal.
  it("shows Ctrl, not Cmd, on a non-Mac platform", () => {
    setPlatform("Win32");
    render(<ShortcutsModal isOpen={true} onClose={() => {}} />);

    expect(document.querySelector("kbd")?.textContent).toBe("Ctrl+?");
  });

  it("shows the Mac symbol on a Mac platform", () => {
    setPlatform("MacIntel");
    render(<ShortcutsModal isOpen={true} onClose={() => {}} />);

    expect(document.querySelector("kbd")?.textContent).toBe("⌘?");
  });
});

describe("the sidebar's reorder shortcut", () => {
  // Sidebar.tsx wires Alt+ArrowUp/ArrowDown to move a focused note or folder,
  // but nothing told a sighted user this dialog exists to list it.
  it("is listed, with its keys", () => {
    render(<ShortcutsModal isOpen={true} onClose={() => {}} />);

    expect(screen.getByText("Reorder Note or Folder")).toBeDefined();
    expect(screen.getByText(/Alt.*↑\/↓/)).toBeDefined();
  });
});
