// The messages between the web app and the player in the frame of a video page
// (docs/contracts/build-play.md). The web app sends its mode, light or dark, what a person can write on the video, the
// playlist of the video, and the paragraph to go to. The code of the video runs in that frame too, so a message of the frame can be false. It can do six things: ask the
// server if it has a new version of the web app, say that the player started, open the dialog of an issue or of a comment on a paragraph that the page
// knows, choose the voice whose times the page shows, hide the lists below the frame, and open the page of a video of the playlist,
// which the server gave.

import {
  type ListedVideo,
  type PageMessage,
  type PageMode,
  type PlayerMessage,
  readPlayerMessage,
  type Paragraph,
  type ShownView,
  type VideoPlaylist,
  type Writing,
} from "aula-contract";
import type { AskVersion } from "aula-inertia/new-version";

/** The attribute of the frame of the player. */
export const PLAYER_FRAME = "data-player";

/** The frame of the player in `document`, if the page has one. */
export const playerFrame = (document: Document): HTMLIFrameElement | null | undefined =>
  document.querySelector<HTMLIFrameElement>(`iframe[${PLAYER_FRAME}]`);

/** Sends `message` to the player in `frame`. */
const send = (frame: HTMLIFrameElement, message: PageMessage): void =>
  frame.contentWindow?.postMessage(message, new URL(frame.src).origin);

/** Tells the player in `frame` the mode of the page. */
export const sendMode = (frame: HTMLIFrameElement, mode: PageMode): void => send(frame, { type: "aula-mode", mode });

/** Tells the player in `frame` what a person can write on its video. */
export const sendTakes = (frame: HTMLIFrameElement, what: Writing): void => send(frame, { type: "aula-takes", what });

/** Tells the player in `frame` the playlist of its video. */
export const sendPlaylist = (frame: HTMLIFrameElement, playlist: VideoPlaylist<ListedVideo>): void =>
  send(frame, { type: "aula-playlist", playlist });

/** Moves the player of `document` to the paragraph `at`. */
export function goTo(document: Document, at: Paragraph): void {
  const frame = playerFrame(document);
  if (frame != null) send(frame, { type: "aula-go", at });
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

/** What the page does with the messages of its player. */
export interface PlayerHeard {
  /** The HTML of the player runs. */
  readonly onStarted: () => void;
  /** A person pressed the write button in the paragraph `at`. */
  readonly onWrite?: ((at: Paragraph) => void) | null | undefined;
  /** The player has this voice now. */
  readonly onNarrator?: ((narrator: string) => void) | null | undefined;
  /** The player shows this view now. */
  readonly onView: (view: ShownView) => void;
  /** The player says that it shows the video `localId` now. */
  readonly onVideo: (localId: string) => void;
}

/** Calls the functions of `page` for the messages of the player in `frame`, until the function that it gives is
 * called. */
export function onPlayer(frame: HTMLIFrameElement, page: PlayerHeard): () => void {
  const window = frame.ownerDocument.defaultView;
  const heard = (event: MessageEvent): void => {
    const message = messageOf(frame, event);
    if (message?.type === "aula-started") page.onStarted();
    if (message?.type === "aula-write") page.onWrite?.(message.at);
    if (message?.type === "aula-narrator") page.onNarrator?.(message.narrator);
    if (message?.type === "aula-view") page.onView(message.view);
    if (message?.type === "aula-video") page.onVideo(message.localId);
  };
  window?.addEventListener("message", heard);
  return () => window?.removeEventListener("message", heard);
}
