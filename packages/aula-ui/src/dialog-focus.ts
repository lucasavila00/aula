/** What gets the focus after a dialog that closed, for its `finalFocus`: `to`, or with no `to` what had it before.
 * Kumo asks for it at the end of the transition, some tenths of a second after the dialog closed. A person can open a
 * menu or another dialog in that time, also in the page around the frame of the player: the focus then stays there. */
export function focusAfterDialog(to: HTMLElement | null | undefined): HTMLElement | boolean {
  if (to == null) return true;
  const { activeElement, body } = to.ownerDocument;
  const free = activeElement == null || activeElement === body || activeElement.closest("[data-closed]") != null;
  return free && to.ownerDocument.hasFocus() ? to : false;
}
