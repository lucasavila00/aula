// The DOM work of the React part of the page that React cannot do with props (#1554): open and
// close a native dialog, and scroll a box with its own scroll to show a row. They are the only
// React effects of the repository: the lint bans the effect hooks in every other file. The focus
// is not here: the shell moves it after React commits the new state (`focusPlayer` and
// `focusSide` of view.ts).

import { useLayoutEffect } from "react";

/** A ref of an element that React renders. */
type ElementRef<T extends HTMLElement> = { current: T | null | undefined };

/** Scrolls `box` (a panel or the list of the playlist box: a box with its own scroll) to show
 * `row`. The page never scrolls for it (`scrollIntoView` would scroll the page too). A box that
 * does not show does not scroll. */
function reveal(box: HTMLElement | null | undefined, row: HTMLElement | null | undefined): void {
  if (!row || !box || box.scrollHeight <= box.clientHeight) return;
  const shown = box.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  if (at.top < shown.top) box.scrollTop -= shown.top - at.top;
  else if (at.bottom > shown.bottom) box.scrollTop += at.bottom - shown.bottom;
}

/** Keeps a native `dialog` open (modal: the rest of the page is inert while it shows) while
 * `open`, and closed when not. */
export function useDialog(ref: ElementRef<HTMLDialogElement>, open: boolean): void {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog == null) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open, ref]);
}

/** Scrolls `box` to show `row` when `key` changes. It does nothing when `key` is null or false. */
export function useReveal(box: ElementRef<HTMLElement>, row: ElementRef<HTMLElement>, key: unknown): void {
  useLayoutEffect(() => {
    if (key == null || key === false) return;
    reveal(box.current, row.current);
  }, [key, box, row]);
}
