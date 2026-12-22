// The messages of the player in the frame of a video page (docs/contracts/build-play.md). The code
// of the video runs in that frame too, so a message can do one thing: ask the Worker if it has a new
// version of the web app.

import { readPlayerMessage } from "aula-cloud-core";

import type { AskVersion } from "./new-version.ts";

/** The attribute of the frame of the player. Its value is the id of the video of the page. */
export const PLAYER_FRAME = "data-player-of";

/** Handles the message `event`: only one of the window of the player's frame in `document`, from
 * the origin of the URL of that frame. */
export function playerMessage(
  document: Document,
  event: Pick<MessageEvent, "data" | "origin" | "source">,
  ask: AskVersion,
): void {
  const frame = document.querySelector<HTMLIFrameElement>(`iframe[${PLAYER_FRAME}]`);
  if (frame == null || event.source !== frame.contentWindow || event.origin !== new URL(frame.src).origin) return;
  const message = readPlayerMessage(event.data);
  if (message == null) return;
  // The URL of the page has the time of its own video only. The frame shows the error of a missing
  // file by itself, so the web app does nothing when it has no new version.
  const same = message.video === frame.getAttribute(PLAYER_FRAME);
  ask(() => undefined, same ? message.seconds : null);
}
