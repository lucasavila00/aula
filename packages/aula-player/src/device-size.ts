// The size of an element in the pixels of the screen (device pixels). A canvas of that size shows each of its pixels on
// one pixel of the screen: the browser does not scale it, so a thin line stays a line.

/** The window of a document. */
type View = NonNullable<Document["defaultView"]>;

/** Calls `changed` after each change of the device pixel ratio of `view` (another screen, a zoom of the page). */
export function watchRatio(view: View, changed: () => void): void {
  const ratio = view.matchMedia(`(resolution: ${String(view.devicePixelRatio)}dppx)`);
  const listener = (): void => {
    watchRatio(view, changed);
    changed();
  };
  ratio.addEventListener("change", listener, { once: true });
}
