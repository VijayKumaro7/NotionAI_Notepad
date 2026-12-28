import { describe, it, expect } from "vitest";
import {
  MAX_TAGS,
  MAX_TAG_LENGTH,
  addTag,
  cleanTag,
  removeTag,
} from "./noteTags";

describe("cleanTag", () => {
  it("drops a leading # and tidies whitespace", () => {
    expect(cleanTag("  ##work   items ")).toBe("work items");
  });

  it("leaves nothing for a bare # or spaces", () => {
    expect(cleanTag("#")).toBe("");
    expect(cleanTag("   ")).toBe("");
  });

  it("stops at the length the server accepts", () => {
    expect(cleanTag("a".repeat(MAX_TAG_LENGTH + 20))).toHaveLength(
      MAX_TAG_LENGTH
    );
  });
});

describe("addTag", () => {
  it("appends a new tag", () => {
    expect(addTag(["work"], "ideas")).toEqual(["work", "ideas"]);
  });

  it("returns the same list for an empty entry", () => {
    const tags = ["work"];
    expect(addTag(tags, " # ")).toBe(tags);
  });

  it("does not add a tag that differs only in case", () => {
    const tags = ["Work"];
    expect(addTag(tags, "work")).toBe(tags);
  });

  it("stops at the limit", () => {
    const tags = Array.from({ length: MAX_TAGS }, (_, i) => `t${i}`);
    expect(addTag(tags, "one more")).toBe(tags);
  });
});

describe("removeTag", () => {
  it("removes exactly that tag", () => {
    expect(removeTag(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });
});
