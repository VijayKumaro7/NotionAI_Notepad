import { useEffect, useCallback } from "react";
import { matchesShortcut, SHORTCUTS, type Shortcut } from "@/lib/shortcuts";

/** Chords a text field already uses, left to the field. */
const FIELD_OWNED_IDS = new Set(["delete-note", "undo", "redo"]);

function ownedByTextField(shortcut: Shortcut): boolean {
  return shortcut.category === "Formatting" || FIELD_OWNED_IDS.has(shortcut.id);
}

interface ShortcutHandlers {
  [key: string]: () => void;
}

/**
 * Custom hook for handling keyboard shortcuts
 * Registers global keyboard event listeners and triggers callbacks
 */
export function useKeyboardShortcuts(handlers: ShortcutHandlers) {
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const matchedShortcut = SHORTCUTS.find(s => matchesShortcut(event, s));
      if (!matchedShortcut || !handlers[matchedShortcut.id]) return;

      // A field keeps its own chords; every other shortcut reaches the app,
      // since most are pressed inside the note.
      const target = event.target as HTMLElement;
      const inField =
        target.tagName === "INPUT" || target.tagName === "TEXTAREA";
      if (inField && ownedByTextField(matchedShortcut)) return;

      event.preventDefault();
      // A chord held down repeats. Each of these is one act (a new note, a
      // save, a toggle), so the repeats are swallowed, not run: holding Ctrl+N
      // made a note for every repeat, and the default is still prevented so
      // the browser does not act on them either.
      if (event.repeat) return;
      handlers[matchedShortcut.id]();
    },
    [handlers]
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [handleKeyDown]);
}
