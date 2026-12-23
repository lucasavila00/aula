// The messages between the web app and the player in the frame of a video page
// (docs/contracts/build-play.md). The web app sends its mode, light or dark, to the player. The code
// of the video runs in that frame too, so a message of the player can do one thing: ask the server if it has a new
// version of the web app.

import { CONTRACT, type PageMessage, type PageMode, readPlayerMessage } from "aula-engine/contract";

import type { AskVersion } from "./new-version.ts";

/** The attribute of the frame of the player. */
export const PLAYER_FRAME = "data-player";

/** The frame of the player in `document`, if the page has one. */
export const playerFrame = (document: Document): HTMLIFrameElement | null | undefined =>
  document.querySelector<HTMLIFrameElement>(`iframe[${PLAYER_FRAME}]`);

/** Tells the player in `frame` the mode of the page. */
export function sendMode(frame: HTMLIFrameElement, mode: PageMode): void {
  const message: PageMessage = { contract: CONTRACT, type: "aula-mode", mode };
  frame.contentWindow?.postMessage(message, new URL(frame.src).origin);
}

/** Handles the message `event`: only one of the window of the player's frame in `document`, from
 * the origin of the URL of that frame. */
export function playerMessage(
  document: Document,
  event: Pick<MessageEvent, "data" | "origin" | "source">,
  ask: AskVersion,
): void {
  const frame = playerFrame(document);
  if (frame == null || event.source !== frame.contentWindow || event.origin !== new URL(frame.src).origin) return;
  // The frame shows the error of a missing file by itself, so the web app does nothing when it has no
  // new version.
  if (readPlayerMessage(event.data) != null) ask(() => undefined);
}
