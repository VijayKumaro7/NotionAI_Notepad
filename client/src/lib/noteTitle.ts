/**
 * The name to show for a note. A title of only spaces is truthy, so `title ||
 * "Untitled"` drew it as an empty row, with a delete button whose name was
 * blank too.
 */
export function noteTitle(
  title: string | null | undefined,
  fallback = "Untitled"
): string {
  return (title ?? "").trim() || fallback;
}
