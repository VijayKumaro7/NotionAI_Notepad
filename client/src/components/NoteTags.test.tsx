import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { toast } from "sonner";
import { NoteTags } from "./NoteTags";
import { MAX_TAGS } from "@/lib/noteTags";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

function setup(tags: string[] = [], noteId = "n1", suggestions: string[] = []) {
  const onChange = vi.fn();
  const view = render(
    <NoteTags
      noteId={noteId}
      tags={tags}
      suggestions={suggestions}
      onChange={onChange}
    />
  );
  const box = () => screen.getByRole("combobox", { name: "Add a tag" });
  return { onChange, view, box };
}

describe("NoteTags", () => {
  it("adds the typed tag on Enter and clears the box", () => {
    const { onChange, box } = setup(["work"]);
    fireEvent.change(box(), { target: { value: "#ideas" } });
    fireEvent.keyDown(box(), { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith(["work", "ideas"]);
    expect((box() as HTMLInputElement).value).toBe("");
  });

  it("takes every entry of a pasted, comma-separated list", () => {
    const { onChange, box } = setup();
    fireEvent.change(box(), { target: { value: "a, b, c" } });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(["a", "b"]);
    expect((box() as HTMLInputElement).value).toBe(" c");
  });

  it("keeps what was typed when the box loses focus", () => {
    const { onChange, box } = setup();
    fireEvent.change(box(), { target: { value: "later" } });
    fireEvent.blur(box());

    expect(onChange).toHaveBeenCalledWith(["later"]);
  });

  it("does not add a duplicate or an empty tag", () => {
    const { onChange, box } = setup(["Work"]);
    fireEvent.change(box(), { target: { value: "work" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    fireEvent.keyDown(box(), { key: "Enter" });

    expect(onChange).not.toHaveBeenCalled();
  });

  it("says so when a pasted list has more tags than fit", () => {
    const atLimit = Array.from({ length: MAX_TAGS - 1 }, (_, i) => `t${i}`);
    const { onChange, box } = setup(atLimit);
    // One of these fits (reaching the limit); the other does not.
    fireEvent.change(box(), { target: { value: "new1, new2, " } });

    expect(onChange).toHaveBeenCalledWith([...atLimit, "new1"]);
    expect(toast.error).toHaveBeenCalledWith(
      `A note can have up to ${MAX_TAGS} tags.`
    );
  });

  it("does not warn when everything typed fits, or is just a duplicate", () => {
    const { onChange, box } = setup(["Work"]);
    fireEvent.change(box(), { target: { value: "work, ideas, " } });

    expect(onChange).toHaveBeenCalledWith(["Work", "ideas"]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("removes a tag from its own button", () => {
    const { onChange } = setup(["a", "b"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove tag a" }));

    expect(onChange).toHaveBeenCalledWith(["b"]);
  });

  // The icon itself is 12px — far under WCAG 2.2's 24px target size — so the
  // button needs padding of its own rather than relying on the glyph's box.
  it("gives the remove button a touch-sized target, not just the icon's own box", () => {
    setup(["a"]);
    const className = screen.getByRole("button", {
      name: "Remove tag a",
    }).className;

    expect(className).toContain("h-6");
    expect(className).toContain("w-6");
  });

  it("drops a half-typed tag when another note opens", () => {
    const { view, box, onChange } = setup([], "n1");
    fireEvent.change(box(), { target: { value: "draft" } });
    view.rerender(
      <NoteTags noteId="n2" tags={[]} suggestions={[]} onChange={onChange} />
    );

    expect((box() as HTMLInputElement).value).toBe("");
  });

  it("offers the workspace's other tags, not the ones already on the note", () => {
    const { view } = setup(["Work"], "n1", ["work", "ideas", "home"]);
    const options = Array.from(
      view.container.querySelectorAll("datalist option")
    ).map(o => (o as HTMLOptionElement).value);

    expect(options).toEqual(["ideas", "home"]);
  });
});
