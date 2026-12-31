// The timer of the browser, for the web app and the card.

/** Calls `run` one time after `ms` milliseconds. The function that it gives cancels that. */
export type Timer = (ms: number, run: () => void) => () => void;

/** The timer of the window `page`. */
export const timer =
  (page: Pick<Window, "setTimeout" | "clearTimeout">): Timer =>
  (ms, run) => {
    const id = page.setTimeout(run, ms);
    return () => {
      page.clearTimeout(id);
    };
  };
