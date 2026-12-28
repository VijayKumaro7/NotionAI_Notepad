/** Trimmed, so a spaces-only title still reads "Untitled". */
export function noteTitle(
  title: string | null | undefined,
  fallback = "Untitled"
): string {
  return (title ?? "").trim() || fallback;
}

/** `YYYY-MM-DD HH:mm` in local time, not UTC. */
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
