// The error of a player that did not start, for each page that has a player in a frame: the page of a video and the card.
//
// A browser that refuses a frame, or that cannot load its page, shows an empty box, and not each browser tells the page
// about it. So the page waits for `aula-started`. `STARTED_SCRIPT` of aula-contract sends this message: the server and the
// card write that script in each page of a player, before the code of the player. The frame stays below the error: a player
// that starts late takes its place.

/** How long a page waits for `aula-started`. */
export const START_MS = 10_000;

/** The classes of the error: it covers the frame. */
export const NOT_STARTED =
  "not-started absolute inset-0 m-0 flex items-center justify-center bg-black px-4 text-center text-white";

/** The text of the error. `fix` says what the person can do. */
export const notStarted = (fix: string): string => `The video did not start. ${fix}`;
