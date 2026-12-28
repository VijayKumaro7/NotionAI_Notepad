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

  it("does not cut an emoji in half at the length limit", () => {
    for (const pad of [
      MAX_TAG_LENGTH - 2,
      MAX_TAG_LENGTH - 1,
      MAX_TAG_LENGTH,
    ]) {
      const tag = cleanTag("a".repeat(pad) + "😀" + "b".repeat(10));
      expect(tag).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
      expect(Buffer.from(tag).toString()).toBe(tag);
    }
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

import { countTags, renameTagIn, uniqueTitle } from "./noteTags";

describe("renameTagIn", () => {
  it("replaces the tag in place", () => {
    expect(renameTagIn(["a", "old", "c"], "old", "new")).toEqual([
      "a",
      "new",
      "c",
    ]);
  });

  it("merges into a tag that is already there, in its spelling", () => {
    expect(renameTagIn(["old", "Work"], "old", "work")).toEqual(["Work"]);
    expect(renameTagIn(["Work", "old"], "old", "work")).toEqual(["Work"]);
  });

  it("allows a change of case on its own", () => {
    expect(renameTagIn(["work"], "work", "Work")).toEqual(["Work"]);
  });

  it("cleans the new name and ignores an empty one", () => {
    expect(renameTagIn(["a"], "a", " #b ")).toEqual(["b"]);
    const tags = ["a"];
    expect(renameTagIn(tags, "a", " # ")).toBe(tags);
  });
});

describe("countTags", () => {
  it("counts notes, not mentions", () => {
    expect(countTags([["a", "b"], ["a"], ["a", "a"], []])).toEqual({
      a: 3,
      b: 1,
    });
  });
});

describe("uniqueTitle", () => {
  it("keeps a title nobody has", () => {
    expect(uniqueTitle("Plan", ["Other"])).toBe("Plan");
  });

  it("numbers from 2, skipping numbers already used", () => {
    expect(uniqueTitle("Plan", ["Plan"])).toBe("Plan 2");
    expect(uniqueTitle("Plan", ["plan ", "Plan 2", "Plan 3"])).toBe("Plan 4");
  });
});
