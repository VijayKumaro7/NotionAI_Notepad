/** Tests the measurement plumbing; real wrapping needs a browser. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cursorPixelPosition } from "./cursorPosition";

const CHAR_WIDTH = 8;

function rectAt(left: number, top: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width: 0,
    height: 0,
    right: left,
    bottom: top,
    toJSON() {
      return this;
    },
  } as DOMRect;
}

/** Fixed-width fake layout; one spy per test. */
function stubLayout(container: HTMLElement, containerRect?: DOMRect) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (this === container) return containerRect ?? rectAt(0, 0);
      if (this.tagName === "SPAN") {
        const before = this.previousSibling?.textContent ?? "";
        return rectAt(before.length * CHAR_WIDTH, 0);
      }
      return rectAt(0, 0);
    }
  );
}

/** Computed styles are empty unless attached. */
function buildTextarea(value: string): {
  container: HTMLDivElement;
  textarea: HTMLTextAreaElement;
} {
  const container = document.createElement("div");
  const textarea = document.createElement("textarea");
  container.appendChild(textarea);
  document.body.appendChild(container);
  textarea.value = value;
  return { container, textarea };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("cursorPixelPosition", () => {
  it("measures the textarea's own value, not the container's text content", () => {
    const { container, textarea } = buildTextarea("hello world");
    stubLayout(container);

    // Must use `.value`, not textContent.
    expect(container.textContent).toBe("");

    const { x, y } = cursorPixelPosition(textarea, container, 5);

    expect(x).toBe(5 * CHAR_WIDTH);
    expect(y).toBe(0);
  });

  it("positions relative to the container, not the viewport", () => {
    const { container, textarea } = buildTextarea("abc");
    stubLayout(container, rectAt(100, 40));

    const { x, y } = cursorPixelPosition(textarea, container, 2);

    expect(x).toBe(2 * CHAR_WIDTH - 100);
    expect(y).toBe(0 - 40);
  });

  it("subtracts the container's own border, not just its position", () => {
    const { container, textarea } = buildTextarea("abc");
    container.style.borderStyle = "solid"; // a width with no style computes to 0
    container.style.borderLeftWidth = "3px";
    container.style.borderTopWidth = "1px";
    stubLayout(container);

    const { x, y } = cursorPixelPosition(textarea, container, 0);

    expect(x).toBe(-3);
    expect(y).toBe(-1);
  });

  it("subtracts how far the textarea has scrolled", () => {
    const { container, textarea } = buildTextarea("a very long line of text");
    textarea.scrollLeft = 40;
    textarea.scrollTop = 12;
    stubLayout(container);

    const { x, y } = cursorPixelPosition(textarea, container, 3);

    expect(x).toBe(3 * CHAR_WIDTH - 40);
    expect(y).toBe(0 - 12);
  });

  it("clamps a position past the end of the text rather than throwing", () => {
    const { container, textarea } = buildTextarea("short");
    stubLayout(container);

    const { x } = cursorPixelPosition(textarea, container, 999);

    expect(x).toBe("short".length * CHAR_WIDTH);
  });

  it("does not leave the measuring element behind", () => {
    const { container, textarea } = buildTextarea("abc");
    stubLayout(container);

    cursorPixelPosition(textarea, container, 1);

    expect(container.children.length).toBe(1);
    expect(container.firstElementChild).toBe(textarea);
  });
});
