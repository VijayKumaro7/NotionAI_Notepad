/** Matches the server's per-tag and per-note limits (`notes.create`). */
export const MAX_TAG_LENGTH = 100;
export const MAX_TAGS = 50;

/** A tag as typed: no leading `#`, no stray whitespace, empty if nothing is left. */
export function cleanTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TAG_LENGTH);
}

/**
 * The tag list with `raw` added, or the same list when it adds nothing: empty,
 * already there (ignoring case, since `Work` and `work` would be two filters)
 * or past the limit.
 */
export function addTag(tags: string[], raw: string): string[] {
  const tag = cleanTag(raw);
  if (!tag || tags.length >= MAX_TAGS) return tags;
  const lower = tag.toLowerCase();
  if (tags.some(t => t.toLowerCase() === lower)) return tags;
  return [...tags, tag];
}

export function removeTag(tags: string[], tag: string): string[] {
  return tags.filter(t => t !== tag);
}
