import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NoteTags } from "./NoteTags";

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

  it("removes a tag from its own button", () => {
    const { onChange } = setup(["a", "b"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove tag a" }));

    expect(onChange).toHaveBeenCalledWith(["b"]);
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
