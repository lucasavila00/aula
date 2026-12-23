// The messages between a player in a frame and the page that shows it (docs/contracts/build-play.md).
//
// The handler of the events of the player (ADR 43) sends a message when a file did not load. That page
// decides what to do. The player waits for no answer, and shows its error.
//
// On a page of the web app of aula-cloud, the full player also has `webApp` (ADR 53): it says where a person
// pressed the comment button, and it moves to a sentence when the web app asks for it.

import { CONTRACT, type PlayerMessage, readPageMessage, type Sentence } from "aula-engine/contract";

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

/** The web app of aula-cloud around the full player. */
export interface WebApp {
  /** Tells the web app that a person pressed the comment button at video second `second`, in the
   * sentence `at`. */
  commented(second: number, at: Sentence): void;
  /** Calls `go` with each sentence that the web app moves to. */
  onGo(go: (at: Sentence) => void): void;
}

/** The web app at the origin `origin`, which shows the page of `window` in a frame. A message of another
 * window or of another origin does nothing. */
export const webApp = (window: Pick<Window, "parent" | "addEventListener">, origin: string): WebApp => ({
  commented: (second, at) => {
    const message: PlayerMessage = { contract: CONTRACT, type: "aula-comment", second, at };
    window.parent.postMessage(message, origin);
  },
  onGo: (go) => {
    window.addEventListener("message", (event) => {
      if (event.source !== window.parent || event.origin !== origin) return;
      const message = readPageMessage(event.data);
      if (message != null) go(message.at);
    });
  },
});
