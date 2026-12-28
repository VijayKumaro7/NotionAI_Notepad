import { useEffect } from "react";

const SITE = "Notepad AI";

/**
 * Set the tab title, restored on leave. Never use a note title: it would
 * land in browser history unencrypted.
 */
export function usePageTitle(title: string): void {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · ${SITE}`;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
