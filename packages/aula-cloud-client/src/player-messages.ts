// The messages between the web app and the player in the frame of a video page
// (docs/contracts/build-play.md). The web app sends its mode, light or dark, and the sentence to go to. The code
// of the video runs in that frame too, so a message of the frame can be false. It can do two things: ask the
// server if it has a new version of the web app, and open the dialog of a comment on a sentence that the page
// knows.

import {
  CONTRACT,
  type PageMessage,
  type PageMode,
  type PlayerMessage,
  readPlayerMessage,
  type Sentence,
} from "aula-engine/contract";

import type { AskVersion } from "./new-version.ts";

/** The attribute of the frame of the player. */
export const PLAYER_FRAME = "data-player";

/** The frame of the player in `document`, if the page has one. */
export const playerFrame = (document: Document): HTMLIFrameElement | null | undefined =>
  document.querySelector<HTMLIFrameElement>(`iframe[${PLAYER_FRAME}]`);

/** Sends `message` to the player in `frame`. */
const send = (frame: HTMLIFrameElement, message: PageMessage): void =>
  frame.contentWindow?.postMessage(message, new URL(frame.src).origin);

/** Tells the player in `frame` the mode of the page. */
export const sendMode = (frame: HTMLIFrameElement, mode: PageMode): void =>
  send(frame, { contract: CONTRACT, type: "aula-mode", mode });

/** Moves the player of `document` to the sentence `at`. */
export function goTo(document: Document, at: Sentence): void {
  const frame = playerFrame(document);
  if (frame != null) send(frame, { contract: CONTRACT, type: "aula-go", at });
}

/** The message `event` of the player in `frame`: only one of the window of the frame, from the origin of
 * the URL of that frame. */
const messageOf = (
  frame: HTMLIFrameElement | null | undefined,
  event: Pick<MessageEvent, "data" | "origin" | "source">,
): PlayerMessage | null | undefined =>
  frame == null || event.source !== frame.contentWindow || event.origin !== new URL(frame.src).origin
    ? null
    : readPlayerMessage(event.data);

/** Asks for the version of the web app when `event` says that a file of the player did not load. */
export function playerMessage(
  document: Document,
  event: Pick<MessageEvent, "data" | "origin" | "source">,
  ask: AskVersion,
): void {
  // The frame shows the error of a missing file by itself, so the web app does nothing when it has no
  // new version.
  if (messageOf(playerFrame(document), event)?.type === "aula-file-missing") ask(() => undefined);
}

/** A press of the comment button: the position in seconds, and the sentence there. */
export type Press = Pick<Extract<PlayerMessage, { readonly type: "aula-comment" }>, "second" | "at">;

/** Calls `pressed` with each press of the comment button of the player in `frame`, until
 * the function that it gives is called. */
export function onCommentButton(frame: HTMLIFrameElement, pressed: (press: Press) => void): () => void {
  const window = frame.ownerDocument.defaultView;
  const heard = (event: MessageEvent): void => {
    const message = messageOf(frame, event);
    if (message?.type === "aula-comment") pressed(message);
  };
  window?.addEventListener("message", heard);
  return () => window?.removeEventListener("message", heard);
}
