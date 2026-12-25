import React, { useRef, useCallback, useMemo, useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  Code,
  Quote,
  Undo2,
  Redo2,
  Clock,
  Share2,
} from "lucide-react";
import {
  SHORTCUTS,
  getShortcutById,
  matchesShortcut,
  formatKeys,
} from "@/lib/shortcuts";
import { prefixLines, type TextRange } from "@/lib/insertText";

interface RichTextEditorProps {
  /** Tells the editor the document changed, so undo history can reset. */
  noteId: string;
  /**
   * The selected text and range. Read from the textarea, since
   * `window.getSelection()` misses it in some browsers.
   */
  onSelectionChange?: (text: string, range: TextRange) => void;
  content: string;
  onChange: (content: string) => void;
  placeholder?: string;
  onShowVersionHistory?: () => void;
  onShowShare?: () => void;
}

export function RichTextEditor({
  noteId,
  onSelectionChange,
  content,
  onChange,
  placeholder = "Start typing…",
  onShowVersionHistory,
  onShowShare,
}: RichTextEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [history, setHistory] = useState<string[]>([content]);
  const [historyIndex, setHistoryIndex] = useState(0);

  // Reset history during render, so a new note never sees the old one.
  const [historyNoteId, setHistoryNoteId] = useState(noteId);
  if (historyNoteId !== noteId) {
    setHistoryNoteId(noteId);
    setHistory([content]);
    setHistoryIndex(0);
  } else if (content !== history[historyIndex]) {
    // An outside change (AI, voice, restore, sync) becomes its own history step
    // so undo can reverse it.
    const next = [...history.slice(0, historyIndex + 1), content];
    setHistory(next);
    setHistoryIndex(next.length - 1);
  }

  // Derived from content, which can change without this editor typing.
  const charCount = content.length;
  const wordCount = useMemo(
    () => content.split(/\s+/).filter(Boolean).length,
    [content]
  );

  const updateContent = useCallback(
    (newContent: string) => {
      onChange(newContent);

      // Update history
      const newHistory = history.slice(0, historyIndex + 1);
      newHistory.push(newContent);
      setHistory(newHistory);
      setHistoryIndex(newHistory.length - 1);
    },
    [history, historyIndex, onChange]
  );

  const handleSelect = useCallback(
    (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
      const { value, selectionStart, selectionEnd } = e.currentTarget;
      onSelectionChange?.(value.slice(selectionStart, selectionEnd), {
        start: selectionStart,
        end: selectionEnd,
      });
    },
    [onSelectionChange]
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      updateContent(e.target.value);
    },
    [updateContent]
  );

  const insertMarkdown = useCallback(
    (before: string, after: string = "") => {
      const textarea = textareaRef.current;
      if (!textarea) return;

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selectedText = content.substring(start, end);
      const newContent =
        content.substring(0, start) +
        before +
        selectedText +
        after +
        content.substring(end);

      updateContent(newContent);

      // Restore cursor position
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(
          start + before.length,
          start + before.length + selectedText.length
        );
      }, 0);
    },
    [content, updateContent]
  );

  const insertLinePrefix = useCallback(
    (prefix: string) => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const next = prefixLines(
        content,
        { start: textarea.selectionStart, end: textarea.selectionEnd },
        prefix
      );
      updateContent(next.content);
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(next.range.start, next.range.end);
      }, 0);
    },
    [content, updateContent]
  );

  const undo = useCallback(() => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      onChange(history[newIndex]);
    }
  }, [history, historyIndex, onChange]);

  const redo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      setHistoryIndex(newIndex);
      onChange(history[newIndex]);
    }
  }, [history, historyIndex, onChange]);

  // Shared by shortcuts and toolbar. heading3 is keyboard-only.
  const formattingActions: Record<string, () => void> = {
    bold: () => insertMarkdown("**", "**"),
    italic: () => insertMarkdown("*", "*"),
    underline: () => insertMarkdown("__", "__"),
    code: () => insertMarkdown("`", "`"),
    heading1: () => insertLinePrefix("# "),
    heading2: () => insertLinePrefix("## "),
    heading3: () => insertLinePrefix("### "),
    "bullet-list": () => insertLinePrefix("- "),
    "numbered-list": () => insertLinePrefix("1. "),
    quote: () => insertLinePrefix("> "),
  };

  // Undo and redo are the Editing-category shortcuts whose state lives here,
  // so the textarea is where they can run; the others are NotesApp's.
  const historyActions: Record<string, () => void> = { undo, redo };

  /**
   * Formatting shortcuts must be handled here: the global handler ignores
   * most keys inside a textarea.
   */
  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    for (const shortcut of SHORTCUTS) {
      const action =
        shortcut.category === "Formatting"
          ? formattingActions[shortcut.id]
          : historyActions[shortcut.id];
      if (action && matchesShortcut(e.nativeEvent, shortcut)) {
        e.preventDefault();
        action();
        return;
      }
    }
  };

  const toolbarButtons = [
    {
      icon: Bold,
      label: "Bold",
      onClick: formattingActions.bold,
      shortcutId: "bold",
    },
    {
      icon: Italic,
      label: "Italic",
      onClick: formattingActions.italic,
      shortcutId: "italic",
    },
    {
      icon: Underline,
      label: "Underline",
      onClick: formattingActions.underline,
      shortcutId: "underline",
    },
    { divider: true },
    {
      icon: Heading1,
      label: "Heading 1",
      onClick: formattingActions.heading1,
      shortcutId: "heading1",
    },
    {
      icon: Heading2,
      label: "Heading 2",
      onClick: formattingActions.heading2,
      shortcutId: "heading2",
    },
    { divider: true },
    {
      icon: List,
      label: "Bullet List",
      onClick: formattingActions["bullet-list"],
      shortcutId: "bullet-list",
    },
    {
      icon: ListOrdered,
      label: "Numbered List",
      onClick: formattingActions["numbered-list"],
      shortcutId: "numbered-list",
    },
    { divider: true },
    {
      icon: Code,
      label: "Code",
      onClick: formattingActions.code,
      shortcutId: "code",
    },
    {
      icon: Quote,
      label: "Quote",
      onClick: formattingActions.quote,
      shortcutId: "quote",
    },
    { divider: true },
    {
      icon: Undo2,
      label: "Undo",
      onClick: undo,
      disabled: historyIndex === 0,
    },
    {
      icon: Redo2,
      label: "Redo",
      onClick: redo,
      disabled: historyIndex === history.length - 1,
    },
    { divider: true },
    {
      icon: Clock,
      label: "Version History",
      onClick: onShowVersionHistory,
    },
    {
      icon: Share2,
      label: "Share",
      onClick: onShowShare,
    },
  ];

  return (
    <div className="flex flex-col h-full bg-card rounded-lg border border-border overflow-hidden focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring">
      {/* Toolbar */}
      <div className="editor-toolbar">
        {toolbarButtons.map((btn, idx) => {
          if ("divider" in btn) {
            return (
              <div
                key={`divider-${idx}`}
                className="h-6 w-px bg-border/50 mx-1"
              />
            );
          }

          const Icon = btn.icon;
          const shortcut = btn.shortcutId
            ? getShortcutById(btn.shortcutId)
            : undefined;
          return (
            <button
              key={btn.label}
              onClick={btn.onClick}
              disabled={btn.disabled}
              title={
                shortcut
                  ? `${btn.label} (${formatKeys(shortcut.keys)})`
                  : btn.label
              }
              className="editor-toolbar-button"
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })}
      </div>

      {/* Editor */}
      <textarea
        ref={textareaRef}
        value={content}
        onChange={handleChange}
        onKeyDown={handleEditorKeyDown}
        onSelect={handleSelect}
        placeholder={placeholder}
        className="editor-textarea flex-1"
        spellCheck="true"
      />

      {/* Footer Stats */}
      <div className="flex items-center justify-between px-4 py-2 bg-card/50 border-t border-border text-xs text-muted-foreground">
        <div className="flex gap-4 shrink-0 whitespace-nowrap tabular-nums">
          <span>
            {charCount} {charCount === 1 ? "character" : "characters"}
          </span>
          <span>
            {wordCount} {wordCount === 1 ? "word" : "words"}
          </span>
        </div>
        <div className="text-xs min-w-0 truncate ml-4 hidden sm:block">
          Tip: Use **bold**, *italic*, # heading, - list
        </div>
      </div>
    </div>
  );
}
