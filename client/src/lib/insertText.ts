export interface TextRange {
  start: number;
  end: number;
}

/**
 * Insert at the cursor, or append on a new line. The range is clamped, as
 * it can outlive the text.
 */
export function insertAtRange(
  content: string,
  range: TextRange | null,
  text: string
): string {
  if (!range) return content + "\n" + text;
  const a = Math.min(Math.max(range.start, 0), content.length);
  const b = Math.min(Math.max(range.end, 0), content.length);
  return (
    content.slice(0, Math.min(a, b)) + text + content.slice(Math.max(a, b))
  );
}

/**
 * Prefix every selected line; heading and list markers only work at line
 * start.
 */
export function prefixLines(
  content: string,
  range: TextRange,
  prefix: string
): { content: string; range: TextRange } {
  const lo = Math.min(
    Math.max(Math.min(range.start, range.end), 0),
    content.length
  );
  const hi = Math.min(
    Math.max(Math.max(range.start, range.end), 0),
    content.length
  );
  const lineStart = lo === 0 ? 0 : content.lastIndexOf("\n", lo - 1) + 1;
  // A selection that ends right after a newline does not touch the next line.
  const last = hi > lo && content[hi - 1] === "\n" ? hi - 1 : hi;
  const head = content.slice(0, lineStart);
  const body = content.slice(lineStart, last);
  const tail = content.slice(last);
  const lines = body.split("\n");
  return {
    content: head + lines.map(l => prefix + l).join("\n") + tail,
    range: {
      start: lo + prefix.length,
      end: hi + prefix.length * lines.length,
    },
  };
}
