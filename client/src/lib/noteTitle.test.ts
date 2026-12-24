import { describe, it, expect } from "vitest";
import { localDate, localFileStamp, localStamp, noteTitle } from "./noteTitle";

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

describe("localStamp", () => {
  it("reads the clock of the zone it runs in, not UTC", () => {
    const at = new Date(2026, 8, 15, 14, 30).getTime();
    expect(localStamp(at)).toBe("2026-09-15 14:30");
  });
});

describe("file name stamps", () => {
  // 23:30 local is the next day in UTC for anyone west of it, which is what
  // toISOString() would have put in the name.
  it("name the local calendar day, late in the evening too", () => {
    const at = new Date(2026, 8, 15, 23, 30, 5).getTime();
    expect(localDate(at)).toBe("2026-09-15");
    expect(localFileStamp(at)).toBe("2026-09-15-23-30-05");
  });
});
