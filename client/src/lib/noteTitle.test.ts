import { describe, it, expect } from "vitest";
import { noteTitle } from "./noteTitle";

describe("noteTitle", () => {
  it("shows a real title without its padding", () => {
    expect(noteTitle("  Plan ")).toBe("Plan");
  });

  it("names an empty or whitespace-only title", () => {
    expect(noteTitle("")).toBe("Untitled");
    expect(noteTitle("   \t")).toBe("Untitled");
    expect(noteTitle(" ", "Untitled Note")).toBe("Untitled Note");
    expect(noteTitle(null)).toBe("Untitled");
  });
});
