import { CloudOff, RefreshCw, Check, CloudUpload } from "lucide-react";
import type { SyncSummary } from "@/lib/syncState";

interface SyncIndicatorProps {
  sync: SyncSummary;
  onRetry: () => void;
}

/**
 * Says whether notes reached the server, loudly when waiting. Renders
 * nothing until the first attempt resolves.
 */
export function SyncIndicator({ sync, onRetry }: SyncIndicatorProps) {
  if (sync.phase === "unknown") return null;

  const { label, title, icon: Icon, spin, tone } = present(sync);

  return (
    <button
      onClick={onRetry}
      className={`btn-notion-secondary btn-notion-sm shrink-0 ${tone}`}
      // Not aria-live: it changes on every autosave.
      aria-label={title}
      title={title}
    >
      <Icon className={`w-4 h-4 sm:mr-2 ${spin ? "animate-spin" : ""}`} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function present(sync: SyncSummary) {
  if (sync.phase === "waiting") {
    const what =
      sync.owed === 0
        ? "Nothing is queued, but the last sync did not go through"
        : sync.owed === 1
          ? "1 change has not reached the server"
          : `${sync.owed} changes have not reached the server`;

    return sync.offline
      ? {
          label: "Offline",
          title: `Offline. ${what}. It will be sent when the network returns.`,
          icon: CloudOff,
          spin: false,
          tone: "btn-notion-warning",
        }
      : {
          label: sync.owed > 0 ? `${sync.owed} waiting` : "Not synced",
          title: `${what}${sync.error ? ` — ${sync.error}` : ""}. Click to try again.`,
          icon: CloudUpload,
          spin: false,
          tone: "btn-notion-warning",
        };
  }

  if (sync.phase === "syncing") {
    return {
      label: "Syncing",
      title: "Syncing with the server.",
      icon: RefreshCw,
      spin: true,
      tone: "",
    };
  }

  return {
    label: sync.offline ? "Offline" : "Synced",
    title: sync.offline
      ? "Offline, with nothing waiting to be sent. Notes written now will sync when the network returns."
      : `Everything on this device is on the server${
          sync.lastSyncedAt ? `, as of ${timeOfDay(sync.lastSyncedAt)}` : ""
        }. Click to sync now.`,
    icon: sync.offline ? CloudOff : Check,
    spin: false,
    tone: "",
  };
}

const timeOfDay = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
