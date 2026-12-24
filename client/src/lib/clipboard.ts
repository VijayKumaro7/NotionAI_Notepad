/**
 * Returns whether the copy happened: writeText can be missing or reject,
 * and some content cannot be shown again.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
