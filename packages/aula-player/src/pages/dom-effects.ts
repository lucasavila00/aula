// The DOM work of the React part of the page that React cannot do with props (#1554): scroll a box
// with its own scroll to show a row. It is the only React effect of the repository: the lint bans the
// effect hooks in every other file. The focus is not here: the shell moves it after React commits the
// new state (`focusPlayer` of view.ts), and Kumo moves it in the tabs and the dialogs.

import { useLayoutEffect } from "react";

/** A ref of an element that React renders. */
type ElementRef<T extends HTMLElement> = { current: T | null | undefined };

/** Scrolls `box` (a panel: a box with its own scroll) to show `row` in its middle, when it is not in
 * view. The page never scrolls for it (`scrollIntoView` would scroll the page too). A box that does not
 * show does not scroll. */
function reveal(box: HTMLElement | null | undefined, row: HTMLElement | null | undefined): void {
  if (!row || !box || box.scrollHeight <= box.clientHeight) return;
  const shown = box.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  if (at.top >= shown.top && at.bottom <= shown.bottom) return;
  box.scrollTop += at.top - shown.top - (shown.height - at.height) / 2;
}

/** Scrolls `box` to show `row` when `key` changes. It does nothing when `key` is null or false. */
export function useReveal(box: ElementRef<HTMLElement>, row: ElementRef<HTMLElement>, key: unknown): void {
  useLayoutEffect(() => {
    if (key == null || key === false) return;
    reveal(box.current, row.current);
  }, [key, box, row]);
}
