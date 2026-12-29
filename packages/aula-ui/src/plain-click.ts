// The click of a link that the app follows by itself.
import type { MouseEvent } from "react";

/** The click handler of a link that gives a plain click (the left button with no key held) to `follow`. Each other click is
 * for the browser: a new tab, a new window or a download. */
export const plainClick =
  (follow: () => void) =>
  (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    follow();
  };
