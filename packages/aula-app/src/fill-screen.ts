// The orientation lock of full screen (#1039). A phone held upright shows a video of a wide
// picture small, even in full screen. So at the start of full screen, when the viewport is higher
// than it is wide, the page asks the browser to turn the screen to landscape. Where the method is
// missing (Safari, a desktop browser) or the browser refuses, full screen stays, and the UI shows
// a toast that says what to do (`lock failed` in ui/state.ts): a failed lock is shown, not
// silent. The browser removes the lock at the end of full screen.

/** What the lock reads of the window: the size of the viewport, and the screen's orientation with
 * its lock (missing in some browsers). */
export interface LockWindow {
  innerWidth: number;
  innerHeight: number;
  screen: { orientation: { type: string; lock?: ((orientation: "landscape") => Promise<void>) | null | undefined } };
}

/** Asks for a landscape lock when the viewport of `window` is higher than it is wide. True when
 * the lock did not occur: the method is missing, or the browser refused. Call it at the start of
 * full screen. */
export async function fillScreen(window: LockWindow): Promise<boolean> {
  if (window.innerHeight <= window.innerWidth) return false;
  const orientation = window.screen.orientation;
  if (typeof orientation.lock !== "function") return true;
  try {
    await orientation.lock("landscape");
    return false;
    // oxlint-disable-next-line aula/no-catch -- a refused lock is not an error of the page: full screen works, and the toast says what to do
  } catch {
    return true;
  }
}
