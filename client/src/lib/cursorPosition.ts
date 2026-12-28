/**
 * Pixel position of a character offset in a textarea. Its text is not DOM
 * content, so mirror it into an off-screen clone with the same font,
 * padding and width.
 */

/** Every property that affects where a character lands once copied over. */
const MIRRORED_PROPERTIES = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "fontVariant",
  "letterSpacing",
  "wordSpacing",
  "lineHeight",
  "tabSize",
  "textTransform",
  "textIndent",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
] as const;

export function cursorPixelPosition(
  textarea: HTMLTextAreaElement,
  container: HTMLElement,
  position: number
): { x: number; y: number } {
  const style = window.getComputedStyle(textarea);
  const paddingLeft = parseFloat(style.paddingLeft) || 0;
  const paddingRight = parseFloat(style.paddingRight) || 0;
  const borderLeft = parseFloat(style.borderLeftWidth) || 0;
  const borderTop = parseFloat(style.borderTopWidth) || 0;

  const mirror = document.createElement("div");
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.wordWrap = "break-word";
  mirror.style.boxSizing = "content-box";
  // Offsets are relative to the padding edge, the same frame as `position:
  // absolute`.
  mirror.style.left = `${textarea.offsetLeft + borderLeft}px`;
  mirror.style.top = `${textarea.offsetTop + borderTop}px`;
  mirror.style.width = `${Math.max(
    textarea.clientWidth - paddingLeft - paddingRight,
    0
  )}px`;
  for (const prop of MIRRORED_PROPERTIES) {
    mirror.style[prop] = style[prop];
  }

  mirror.appendChild(
    document.createTextNode(textarea.value.slice(0, position))
  );
  // A span with a zero-width character: an empty one, at the end of a line,
  // has no box of its own to measure.
  const marker = document.createElement("span");
  marker.textContent = "​";
  mirror.appendChild(marker);

  container.appendChild(mirror);
  const markerRect = marker.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  container.removeChild(mirror);

  // Subtract the container's border: absolute children sit at the padding edge.
  const containerStyle = window.getComputedStyle(container);
  const containerBorderLeft = parseFloat(containerStyle.borderLeftWidth) || 0;
  const containerBorderTop = parseFloat(containerStyle.borderTopWidth) || 0;

  return {
    x:
      markerRect.left -
      containerRect.left -
      containerBorderLeft -
      textarea.scrollLeft,
    y:
      markerRect.top -
      containerRect.top -
      containerBorderTop -
      textarea.scrollTop,
  };
}
