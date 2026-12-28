/** Matches the server's per-tag and per-note limits (`notes.create`). */
export const MAX_TAG_LENGTH = 100;
export const MAX_TAGS = 50;

/** A tag as typed: no leading `#`, no stray whitespace, empty if nothing is left. */
export function cleanTag(raw: string): string {
  const cut = raw
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TAG_LENGTH);
  // A cut between the halves of an emoji leaves a lone surrogate, which has
  // no UTF-8 form and reaches the server as U+FFFD.
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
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

/**
 * `tags` with every `from` replaced by `to`, merged into a tag that is already
 * there (ignoring case, keeping the spelling that was there) and never listed
 * twice. A rename that lands on an existing tag is a merge.
 */
export function renameTagIn(
  tags: string[],
  from: string,
  to: string
): string[] {
  const target = cleanTag(to);
  if (!target) return tags;
  const lower = target.toLowerCase();
  const existing = tags.find(t => t !== from && t.toLowerCase() === lower);
  const name = existing ?? target;

  const result: string[] = [];
  for (const tag of tags) {
    const next = tag === from ? name : tag;
    if (!result.some(t => t.toLowerCase() === next.toLowerCase())) {
      result.push(next);
    }
  }
  return result;
}

/** How many notes carry each tag. */
export function countTags(noteTags: string[][]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const tags of noteTags) {
    for (const tag of new Set(tags)) counts[tag] = (counts[tag] ?? 0) + 1;
  }
  return counts;
}

/**
 * `title`, or `title 2`, `title 3`… when a note in the same place already has
 * it (ignoring case and padding).
 */
export function uniqueTitle(title: string, taken: string[]): string {
  const used = new Set(taken.map(t => t.trim().toLowerCase()));
  if (!used.has(title.trim().toLowerCase())) return title;
  for (let n = 2; ; n++) {
    const candidate = `${title} ${n}`;
    if (!used.has(candidate.trim().toLowerCase())) return candidate;
  }
}
