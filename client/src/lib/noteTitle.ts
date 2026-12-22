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

/**
 * `YYYY-MM-DD HH:mm` in the viewer's own time zone. `toISOString()` is UTC, so
 * a stamp built from it with no zone named read hours away from the clock on
 * the wall for anyone not on UTC.
 */
export function localStamp(at: number): string {
  return `${localDate(at)} ${localClock(at)}`;
}

const two = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` of the local calendar day, for a file name. */
export function localDate(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function localClock(at: number, seconds = false): string {
  const d = new Date(at);
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return seconds ? `${hm}:${two(d.getSeconds())}` : hm;
}

/** `YYYY-MM-DD-HH-mm-ss` in local time, for a file name that sorts. */
export function localFileStamp(at: number): string {
  return `${localDate(at)}-${localClock(at, true).replace(/:/g, "-")}`;
}
