// The handler of the events of a player in a frame (ADR 43): it sends a message to the page that shows
// the frame when a file did not load (`PlayerMessage`, docs/contracts/build-play.md). That page decides
// what to do. The player waits for no answer, and shows its error.

import { CONTRACT, type PlayerMessage } from "aula-engine/contract";

import type { PlayerEventHandler } from "./player-events.ts";

/** The message that the file at the URL `url` did not load. The URL can have the token of a card: the
 * message has only the name of the file. */
const fileMissing = (url: string): PlayerMessage => ({
  contract: CONTRACT,
  type: "aula-file-missing",
  file: new URL(url).pathname.split("/").at(-1) ?? "",
});

/** The handler that sends the message to `parent`, the window that shows the frame, when it is of the
 * origin `origin`. */
export const frameHost =
  (parent: Pick<Window, "postMessage">, origin: string): PlayerEventHandler =>
  (event) => {
    if (event.kind === "file-missing") parent.postMessage(fileMissing(event.file), origin);
    return Promise.resolve(false);
  };
