// The messages of the player in the frame of a video page (docs/contracts/build-play.md). The code
// of the video runs in that frame too, so a message can do one thing: ask the server if it has a new
// version of the web app.

import { readPlayerMessage } from "aula-engine/contract";

import type { AskVersion } from "./new-version.ts";

/** The attribute of the frame of the player. */
export const PLAYER_FRAME = "data-player";

/** Handles the message `event`: only one of the window of the player's frame in `document`, from
 * the origin of the URL of that frame. */
export function playerMessage(
  document: Document,
  event: Pick<MessageEvent, "data" | "origin" | "source">,
  ask: AskVersion,
): void {
  const frame = document.querySelector<HTMLIFrameElement>(`iframe[${PLAYER_FRAME}]`);
  if (frame == null || event.source !== frame.contentWindow || event.origin !== new URL(frame.src).origin) return;
  // The frame shows the error of a missing file by itself, so the web app does nothing when it has no
  // new version.
  if (readPlayerMessage(event.data) != null) ask(() => undefined);
}
