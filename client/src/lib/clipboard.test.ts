/** writeText cannot be assumed to succeed. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { copyToClipboard } from "./clipboard";

const originalClipboard = navigator.clipboard;

afterEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: originalClipboard,
    configurable: true,
  });
  vi.restoreAllMocks();
});

describe("when the clipboard API works", () => {
  it("returns true and actually writes the text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    expect(await copyToClipboard("the phrase")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("the phrase");
  });
});

describe("when the browser refuses", () => {
  it("returns false rather than throwing, when writeText rejects", async () => {
    // Browsers may reject the write.
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: vi.fn().mockRejectedValue(new DOMException("denied")),
      },
      configurable: true,
    });

    await expect(copyToClipboard("secret")).resolves.toBe(false);
  });

  it("returns false rather than throwing, when clipboard is undefined", async () => {
    // Over plain HTTP navigator.clipboard is missing.
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });

    await expect(copyToClipboard("secret")).resolves.toBe(false);
  });
});
