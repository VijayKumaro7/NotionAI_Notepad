import { useEffect } from "react";

const FONTS_LINK_ID = "workspace-fonts";
const FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600&display=swap";

/**
 * The workspace fonts, set on <html> so portals inherit them, and loaded
 * only when the workspace mounts.
 */
export function useWorkspaceFonts(): void {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("workspace");

    if (!document.getElementById(FONTS_LINK_ID)) {
      const link = document.createElement("link");
      link.id = FONTS_LINK_ID;
      link.rel = "stylesheet";
      link.href = FONTS_HREF;
      document.head.appendChild(link);
    }

    return () => root.classList.remove("workspace");
  }, []);
}
