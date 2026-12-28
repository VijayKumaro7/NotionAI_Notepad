import { CopyPlus, KeyRound, X } from "lucide-react";

interface ConflictNoticeProps {
  /** How many conflicting copies were kept since this tab opened. */
  count: number;
  onDismiss: () => void;
}

interface UnreadableNoticeProps {
  /** Rows the server holds that this browser has no key for. */
  count: number;
}

/**
 * Says both versions of a conflicted note were kept. Stays until dismissed,
 * since the copy is easy to miss.
 */
export function ConflictNotice({ count, onDismiss }: ConflictNoticeProps) {
  if (count < 1) return null;

  return (
    <div
      // Not an alert: nothing is wrong and nothing needs doing right now. The
      // work is safe — this is telling someone where the second copy went.
      role="status"
      className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
    >
      <CopyPlus className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1 leading-relaxed">
        {count === 1
          ? "A note was edited in two places at once. Both versions were kept — the other one is in this folder as a conflicting copy."
          : `${count} notes were edited in two places at once. Both versions of each were kept — the others are in the same folders as conflicting copies.`}
      </p>
      <button
        onClick={onDismiss}
        className="shrink-0 rounded p-1 hover:bg-amber-500/20 focus:outline-none focus:ring-2 focus:ring-ring"
        aria-label="Dismiss the conflicting copy notice"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/**
 * The server holds notes this browser has no key for. Say so, or a new
 * device looks like data loss.
 */
export function UnreadableNotice({ count }: UnreadableNoticeProps) {
  if (count < 1) return null;

  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-lg border border-border bg-muted/60 px-3 py-2 text-sm text-muted-foreground"
    >
      <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1 leading-relaxed">
        {count === 1
          ? "One note on the server was written in a different browser and cannot be read here — it is encrypted with a key that never left that device. It has been left untouched."
          : `${count} notes on the server were written in a different browser and cannot be read here — they are encrypted with a key that never left that device. They have been left untouched.`}
      </p>
    </div>
  );
}
