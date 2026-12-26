// The size of an element in the pixels of the screen (device pixels). A canvas of that size shows each of its pixels on
// one pixel of the screen: the browser does not scale it, so a thin line stays a line.

import type { StillSize } from "./render/still.ts";

/** The window of a document. */
type View = NonNullable<Document["defaultView"]>;

/** Calls `changed` after each change of the device pixel ratio of `view` (another screen, a zoom of the page), until
 * `stop` stops it. */
export function watchRatio(view: View, changed: () => void, stop?: AbortSignal | null | undefined): void {
  const ratio = view.matchMedia(`(resolution: ${String(view.devicePixelRatio)}dppx)`);
  const listener = (): void => {
    watchRatio(view, changed, stop);
    changed();
  };
  ratio.addEventListener("change", listener, stop == null ? { once: true } : { once: true, signal: stop });
}

/** Calls `changed` with the size of `box` in device pixels now, and after each change of it. Gives what stops it. The
 * browser says the exact size, also when an edge of the box is between two pixels. Safari does not: there it is the CSS
 * size times the device pixel ratio. */
export function watchDeviceSize(box: Element, view: View, changed: (size: StillSize) => void): () => void {
  const exact = "devicePixelContentBoxSize" in view.ResizeObserverEntry.prototype;
  const observer = new view.ResizeObserver(([entry]) => {
    const [size] = (exact ? entry?.devicePixelContentBoxSize : entry?.contentBoxSize) ?? [];
    if (size == null) return;
    const scale = exact ? 1 : view.devicePixelRatio;
    changed({ width: Math.round(size.inlineSize * scale), height: Math.round(size.blockSize * scale) });
  });
  observer.observe(box, { box: exact ? "device-pixel-content-box" : "content-box" });
  const stop = new AbortController();
  if (!exact)
    watchRatio(
      view,
      () => {
        // The CSS size can stay the same: a new observation calls with it again.
        observer.unobserve(box);
        observer.observe(box);
      },
      stop.signal,
    );
  return () => {
    observer.disconnect();
    stop.abort();
  };
}
