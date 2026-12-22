// The handler of the events of a player in a frame (ADR 43): it sends each event as a message to
// the page that shows the frame (`PlayerMessage`, docs/contracts/build-play.md). That page decides
// what to do. The player waits for no answer, and shows its error.

import { CONTRACT, type PlayerMessage } from "aula-cloud-core";

import type { PlayerEvent, PlayerEventHandler } from "./player-events.ts";

/** The message of `event`. The URL of a file can have the token of a card: the message has only the
 * name of the file. */
function messageOf(event: PlayerEvent): PlayerMessage {
  const moment = event.moment();
  const place = {
    contract: CONTRACT,
    video: event.video,
    seconds: moment == null ? null : moment.seconds,
  };
  if (event.kind === "page-opened") return { ...place, type: "aula-page-opened" };
  return { ...place, type: "aula-file-missing", file: new URL(event.file).pathname.split("/").at(-1) ?? "" };
}

/** The handler that sends each event to `parent`, the window that shows the frame, when it is of the
 * origin `origin`. */
export const frameHost =
  (parent: Pick<Window, "postMessage">, origin: string): PlayerEventHandler =>
  (event) => {
    parent.postMessage(messageOf(event), origin);
    return Promise.resolve(false);
  };
