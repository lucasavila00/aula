// The orientation lock of full screen (#1039). A phone held upright shows a video of a wide
// picture small, even in full screen. So after a tap on full screen, when the viewport is higher
// than it is wide, the page asks the browser to turn the screen to landscape. Where the method is
// missing (Safari, a desktop browser) or the browser refuses, full screen stays, and a toast says
// what to do: a failed lock is shown, not silent. The browser removes the lock at the end of full
// screen.

/** The toast of a lock that did not occur. */
export const TURN_TEXT = "Turn the device to fill the screen.";

/** How long that toast shows, in milliseconds. */
export const TURN_MS = 4000;

/** What the lock reads of the window: the size of the viewport, and the screen's orientation with
 * its lock (missing in some browsers). */
export interface LockWindow {
  innerWidth: number;
  innerHeight: number;
  screen: { orientation: { type: string; lock?: (orientation: "landscape") => Promise<void> } };
}

/** Asks for a landscape lock, when the viewport of `window` is higher than it is wide. `toast`
 * gets `TURN_TEXT` when the method is missing or the browser refuses. Call it at the start of full
 * screen. */
export async function fillScreen(window: LockWindow, toast: (text: string) => void): Promise<void> {
  if (window.innerHeight <= window.innerWidth) return;
  const orientation = window.screen.orientation;
  if (typeof orientation.lock !== "function") {
    toast(TURN_TEXT);
    return;
  }
  // oxlint-disable-next-line aula/no-catch -- a refused lock is not an error of the page: full screen works, and the toast says what to do
  await orientation.lock("landscape").catch(() => {
    toast(TURN_TEXT);
  });
}
