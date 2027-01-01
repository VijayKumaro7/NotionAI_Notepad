import { useEffect, useId, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import {
  MAX_TAGS,
  MAX_TAG_LENGTH,
  addTag,
  cleanTag,
  removeTag,
} from "@/lib/noteTags";

interface NoteTagsProps {
  noteId: string;
  tags: string[];
  /** Tags used elsewhere in the workspace, offered as completions. */
  suggestions: string[];
  onChange: (tags: string[]) => void;
}

export function NoteTags({
  noteId,
  tags,
  suggestions,
  onChange,
}: NoteTagsProps) {
  const [draft, setDraft] = useState("");
  const listId = useId();
  const have = new Set(tags.map(t => t.toLowerCase()));
  const options = suggestions.filter(t => !have.has(t.toLowerCase()));

  // What was being typed belongs to the note it was typed for.
  useEffect(() => setDraft(""), [noteId]);

  // Several entries at once (a pasted "a, b") build on each other, not on
  // `tags`. A real, new tag that still doesn't fit is dropped by the limit,
  // not by being empty or a duplicate — that's the one case worth saying so.
  const commit = (...entries: string[]) => {
    let next = tags;
    let droppedByLimit = false;
    for (const entry of entries) {
      const before = next;
      next = addTag(next, entry);
      if (next === before && before.length >= MAX_TAGS && cleanTag(entry)) {
        droppedByLimit = true;
      }
    }
    if (next !== tags) onChange(next);
    if (droppedByLimit) toast.error(`A note can have up to ${MAX_TAGS} tags.`);
  };

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {tags.map(tag => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-xs text-secondary-foreground"
        >
          {tag}
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            // The icon alone is 12px; padded out to a touch-friendly target
            // rather than the glyph's own tiny box.
            className="-m-1 flex h-6 w-6 items-center justify-center rounded-full hover:text-destructive"
            onClick={() => onChange(removeTag(tags, tag))}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      {tags.length < MAX_TAGS && (
        <Input
          value={draft}
          variant="notion"
          aria-label="Add a tag"
          list={listId}
          placeholder="Add a tag…"
          maxLength={MAX_TAG_LENGTH}
          className="h-7 w-36 text-xs"
          onChange={e => {
            const value = e.target.value;
            // A comma ends a tag, as it does in most tag boxes.
            if (value.includes(",")) {
              commit(...value.split(",").slice(0, -1));
              setDraft(value.slice(value.lastIndexOf(",") + 1));
            } else setDraft(value);
          }}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commit(draft);
              setDraft("");
            }
          }}
          onBlur={() => {
            commit(draft);
            setDraft("");
          }}
        />
      )}
      <datalist id={listId}>
        {options.map(tag => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
    </div>
  );
}
