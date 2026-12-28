/** Advertised Formatting shortcuts must work in the textarea. */

import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { RichTextEditor } from "./RichTextEditor";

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

function getTextarea() {
  return screen.getByPlaceholderText("Start typing…") as HTMLTextAreaElement;
}

describe("formatting shortcuts reaching the textarea", () => {
  it("Ctrl+B wraps the selection, the same as clicking Bold, on a non-Mac platform", () => {
    setPlatform("Win32");
    const onChange = vi.fn();
    render(
      <RichTextEditor noteId="n" content="hello world" onChange={onChange} />
    );

    const textarea = getTextarea();
    textarea.setSelectionRange(0, 5); // "hello"
    fireEvent.keyDown(textarea, { key: "b", ctrlKey: true });

    expect(onChange).toHaveBeenCalledWith("**hello** world");
  });

  it("Cmd+B (metaKey) wraps the selection on a Mac platform", () => {
    setPlatform("MacIntel");
    const onChange = vi.fn();
    render(
      <RichTextEditor noteId="n" content="hello world" onChange={onChange} />
    );

    const textarea = getTextarea();
    textarea.setSelectionRange(0, 5);
    fireEvent.keyDown(textarea, { key: "b", metaKey: true });

    expect(onChange).toHaveBeenCalledWith("**hello** world");
  });

  it("a bare 'b' with no modifier does not trigger Bold", () => {
    setPlatform("Win32");
    const onChange = vi.fn();
    render(
      <RichTextEditor noteId="n" content="hello world" onChange={onChange} />
    );

    const textarea = getTextarea();
    textarea.setSelectionRange(0, 5);
    fireEvent.keyDown(textarea, { key: "b" });

    expect(onChange).not.toHaveBeenCalled();
  });

  it("Ctrl+Alt+3 inserts a Heading 3 marker, though no toolbar button exists for it", () => {
    setPlatform("Win32");
    const onChange = vi.fn();
    render(<RichTextEditor noteId="n" content="note" onChange={onChange} />);

    const textarea = getTextarea();
    textarea.setSelectionRange(0, 0);
    fireEvent.keyDown(textarea, { key: "3", ctrlKey: true, altKey: true });

    expect(onChange).toHaveBeenCalledWith("### note");
  });
});

describe("toolbar tooltips", () => {
  it("show the platform-correct key combo on a non-Mac platform", () => {
    setPlatform("Win32");
    render(<RichTextEditor noteId="n" content="" onChange={() => {}} />);

    expect(screen.getByTitle("Bold (Ctrl+B)")).toBeTruthy();
    expect(screen.getByTitle("Italic (Ctrl+I)")).toBeTruthy();
  });

  it("show the Mac symbol on a Mac platform", () => {
    setPlatform("MacIntel");
    render(<RichTextEditor noteId="n" content="" onChange={() => {}} />);

    expect(screen.getByTitle("Bold (⌘B)")).toBeTruthy();
  });

  it("falls back to the plain label for a button with no shortcut, like Undo", () => {
    setPlatform("Win32");
    render(<RichTextEditor noteId="n" content="" onChange={() => {}} />);

    expect(screen.getByTitle("Undo")).toBeTruthy();
  });
});

describe("undo and redo shortcuts reaching the textarea", () => {
  // The editor's history only grows through its own onChange, so it has to be
  // fed back the content it reports, the way NotesApp does.
  function Harness({ onChange }: { onChange: (c: string) => void }) {
    const [content, setContent] = useState("a");
    return (
      <RichTextEditor
        noteId="n"
        content={content}
        onChange={c => {
          setContent(c);
          onChange(c);
        }}
      />
    );
  }

  const type = (textarea: HTMLTextAreaElement, value: string) =>
    fireEvent.change(textarea, { target: { value } });

  it("Ctrl+Z steps back through edits and Ctrl+Shift+Z steps forward again", () => {
    setPlatform("Win32");
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const textarea = getTextarea();

    type(textarea, "ab");
    type(textarea, "abc");

    fireEvent.keyDown(textarea, { key: "z", ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith("ab");

    fireEvent.keyDown(textarea, { key: "z", ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith("a");

    fireEvent.keyDown(textarea, { key: "Z", ctrlKey: true, shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith("ab");
  });

  it("Cmd+Z (metaKey) undoes on a Mac platform", () => {
    setPlatform("MacIntel");
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const textarea = getTextarea();

    type(textarea, "ab");
    fireEvent.keyDown(textarea, { key: "z", metaKey: true });

    expect(onChange).toHaveBeenLastCalledWith("a");
  });

  it("undoing with nothing to undo changes nothing", () => {
    setPlatform("Win32");
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    fireEvent.keyDown(getTextarea(), { key: "z", ctrlKey: true });

    expect(onChange).not.toHaveBeenCalled();
  });

  it("the character count follows an undo", () => {
    setPlatform("Win32");
    render(<Harness onChange={() => {}} />);
    const textarea = getTextarea();

    type(textarea, "abcd");
    expect(screen.getByText(/4 characters/i)).toBeTruthy();

    fireEvent.keyDown(textarea, { key: "z", ctrlKey: true });
    expect(screen.getByText(/^1 character$/i)).toBeTruthy();
  });
});

/** Feeds onChange back, like the real parent of this controlled component. */
type HostApi = {
  calls: string[];
  setContent: (content: string) => void;
  switchTo: (noteId: string, content: string) => void;
};

function Host({
  api,
  noteId,
  content,
}: {
  api: HostApi;
  noteId: string;
  content: string;
}) {
  const [id, setId] = useState(noteId);
  const [text, setText] = useState(content);
  api.setContent = setText;
  api.switchTo = (nextId, nextContent) => {
    setId(nextId);
    setText(nextContent);
  };
  return (
    <RichTextEditor
      noteId={id}
      content={text}
      onChange={c => {
        api.calls.push(c);
        setText(c);
      }}
    />
  );
}

function mountHost(noteId: string, content: string) {
  const api: HostApi = {
    calls: [],
    setContent: () => {},
    switchTo: () => {},
  };
  render(<Host api={api} noteId={noteId} content={content} />);
  return api;
}

const undoKey = () =>
  fireEvent.keyDown(getTextarea(), { key: "z", ctrlKey: true });
const redoKey = () =>
  fireEvent.keyDown(getTextarea(), { key: "Z", ctrlKey: true, shiftKey: true });

/** Undo history and counts must not carry across notes. */
describe("switching notes", () => {
  it("does not undo into the previous note's text", () => {
    setPlatform("Win32");
    const api = mountHost("a", "alpha");

    act(() => api.switchTo("b", "bravo"));
    fireEvent.change(getTextarea(), { target: { value: "bravo!" } });
    undoKey();

    expect(getTextarea().value).toBe("bravo");
  });

  it("has nothing to undo on a note it has just switched to", () => {
    setPlatform("Win32");
    const api = mountHost("a", "alpha");
    fireEvent.change(getTextarea(), { target: { value: "alpha!" } });

    act(() => api.switchTo("b", "bravo"));
    api.calls.length = 0;
    undoKey();

    expect(api.calls).toEqual([]);
    expect(getTextarea().value).toBe("bravo");
  });
});

describe("counts", () => {
  it("describe the content the editor is showing, not the content it started with", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <RichTextEditor noteId="a" content="one two" onChange={onChange} />
    );
    expect(screen.getByText("7 characters")).toBeTruthy();
    expect(screen.getByText("2 words")).toBeTruthy();

    // What an AI insertion, a voice transcription, a restored version or a
    // sync does: the parent changes the content, the editor did not type it.
    rerender(
      <RichTextEditor
        noteId="a"
        content="one two three four"
        onChange={onChange}
      />
    );

    expect(screen.getByText("18 characters")).toBeTruthy();
    expect(screen.getByText("4 words")).toBeTruthy();
  });
});

/**
 * Selection comes from the textarea's select event, not
 * window.getSelection().
 */
describe("reporting the selection", () => {
  it("reports the selected text from the textarea itself", () => {
    const onSelectionChange = vi.fn();
    render(
      <RichTextEditor
        noteId="n"
        content="hello world"
        onChange={() => {}}
        onSelectionChange={onSelectionChange}
      />
    );

    const textarea = getTextarea();
    textarea.setSelectionRange(6, 11);
    fireEvent.select(textarea);

    expect(onSelectionChange).toHaveBeenLastCalledWith("world", {
      start: 6,
      end: 11,
    });
  });

  it("reports an empty selection once it collapses", () => {
    const onSelectionChange = vi.fn();
    render(
      <RichTextEditor
        noteId="n"
        content="hello world"
        onChange={() => {}}
        onSelectionChange={onSelectionChange}
      />
    );

    const textarea = getTextarea();
    textarea.setSelectionRange(0, 5);
    fireEvent.select(textarea);
    textarea.setSelectionRange(3, 3);
    fireEvent.select(textarea);

    expect(onSelectionChange).toHaveBeenLastCalledWith("", {
      start: 3,
      end: 3,
    });
  });

  it("does not need a listener", () => {
    render(
      <RichTextEditor noteId="n" content="hello world" onChange={() => {}} />
    );
    const textarea = getTextarea();
    textarea.setSelectionRange(0, 5);

    expect(() => fireEvent.select(textarea)).not.toThrow();
  });
});

/** Outside content changes must be undoable. */
describe("a change the editor did not make", () => {
  it("can be undone", () => {
    setPlatform("Win32");
    const api = mountHost("n", "hello");

    act(() => api.setContent("hello world"));
    undoKey();

    expect(getTextarea().value).toBe("hello");
  });

  it("can be redone after it is undone", () => {
    setPlatform("Win32");
    const api = mountHost("n", "hello");

    act(() => api.setContent("hello world"));
    undoKey();
    // Checked in between, or an undo that does nothing followed by a redo that
    // does nothing would end where it began and pass.
    expect(getTextarea().value).toBe("hello");
    redoKey();

    expect(getTextarea().value).toBe("hello world");
  });

  it("undoes the insertion and not the typing before it", () => {
    setPlatform("Win32");
    const api = mountHost("n", "a");
    fireEvent.change(getTextarea(), { target: { value: "ab" } });

    act(() => api.setContent("ab + inserted"));
    undoKey();
    expect(getTextarea().value).toBe("ab");

    undoKey();
    expect(getTextarea().value).toBe("a");
  });

  it("does not add a history entry for content the editor itself typed", () => {
    setPlatform("Win32");
    const api = mountHost("n", "a");

    fireEvent.change(getTextarea(), { target: { value: "ab" } });
    undoKey();
    expect(getTextarea().value).toBe("a");

    api.calls.length = 0;
    undoKey();
    expect(api.calls).toEqual([]);
  });
});

describe("line markers go at the start of the line", () => {
  const press = (content: string, at: number, key: string, alt = true) => {
    setPlatform("Win32");
    const onChange = vi.fn();
    render(<RichTextEditor noteId="n" content={content} onChange={onChange} />);
    const textarea = getTextarea();
    textarea.setSelectionRange(at, at);
    fireEvent.keyDown(textarea, { key, ctrlKey: true, altKey: alt });
    return onChange;
  };

  it("a heading with the cursor mid-line marks the line, not the cursor", () => {
    const onChange = press("hello world", 6, "1");
    expect(onChange).toHaveBeenCalledWith("# hello world");
  });

  it("only the cursor's line changes in a longer note", () => {
    const onChange = press("one\ntwo three\nfour", 8, "2");
    expect(onChange).toHaveBeenCalledWith("one\n## two three\nfour");
  });
});

describe("the footer counts", () => {
  it("say one word and one character in the singular, and none in the plural", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <RichTextEditor noteId="a" content="" onChange={onChange} />
    );
    expect(screen.getByText("0 characters")).toBeTruthy();
    expect(screen.getByText("0 words")).toBeTruthy();

    rerender(<RichTextEditor noteId="a" content="a" onChange={onChange} />);
    expect(screen.getByText("1 character")).toBeTruthy();
    expect(screen.getByText("1 word")).toBeTruthy();

    rerender(<RichTextEditor noteId="a" content="a b" onChange={onChange} />);
    expect(screen.getByText("3 characters")).toBeTruthy();
    expect(screen.getByText("2 words")).toBeTruthy();
  });
});
