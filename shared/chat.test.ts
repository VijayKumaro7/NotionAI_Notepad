import { describe, it, expect } from "vitest";
import { CHAT_LIMITS, chatPayloadSize, cutUnits } from "./chat";

describe("chatPayloadSize", () => {
  it("counts the message on its own", () => {
    expect(chatPayloadSize({ message: "hello" })).toBe(5);
  });

  it("counts the turns that will be resent", () => {
    expect(
      chatPayloadSize({
        message: "hello",
        history: [
          { role: "user", content: "hi" },
          { role: "assistant", content: "hey" },
        ],
      })
    ).toBe(10);
  });

  it("counts the note, which is what usually fills the budget", () => {
    expect(
      chatPayloadSize({ message: "summarise", noteContext: "x".repeat(1_000) })
    ).toBe(1_009);
  });

  it("leaves room for a message once a full-size note is attached", () => {
    const spare =
      CHAT_LIMITS.total -
      chatPayloadSize({
        message: "",
        noteContext: "x".repeat(CHAT_LIMITS.noteContext),
      });
    expect(spare).toBeGreaterThanOrEqual(CHAT_LIMITS.message);
  });
});

describe("cutUnits", () => {
  it("cuts plain text at the limit", () => {
    expect(cutUnits("abcdef", 3)).toBe("abc");
    expect(cutUnits("abc", 10)).toBe("abc");
  });

  it("does not end in half an emoji", () => {
    const text = "a".repeat(9) + "😀" + "b";
    for (const max of [9, 10, 11]) {
      const out = cutUnits(text, max);
      expect(Buffer.from(out).toString()).toBe(out);
    }
    expect(cutUnits(text, 10)).toBe("a".repeat(9));
    expect(cutUnits(text, 11)).toBe("a".repeat(9) + "😀");
  });
});
