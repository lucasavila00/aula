// The messages between a player in a frame and the page that shows it (docs/contracts/build-play.md).
//
// The handler of the events of the player (ADR 43) sends a message when a file did not load. That page
// decides what to do. The player waits for no answer, and shows its error.
//
// In a card that takes a comment, the lite player has `card`: it says where a person pressed the comment button, and
// where the video paused.
//
// On a page of the web app of aula-cloud, the full player also has `webApp` (ADR 53): it has the mode of the web
// app, it says where a person pressed the comment button, and it moves to a sentence when the web app asks for it.

import { CONTRACT, type PageMode, type PlayerMessage, readPageMessage, type Sentence } from "aula-engine/contract";

import type { PageModeSource } from "./page-mode.ts";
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

/** The card of aula-cloud around the lite player. */
export interface Card {
  /** Tells the card that a person pressed the comment button at video second `second`, in the sentence `at`. */
  commented(second: number, at: Sentence): void;
  /** Tells the card that the video paused there. */
  paused(second: number, at: Sentence): void;
}

/** The card in the window `parent`. Its origin is opaque or of the chat app, and the player cannot know it: the
 * target is `*`, and a message has no secret. */
export function cardOf(parent: Pick<Window, "postMessage">): Card {
  const send =
    (type: "aula-comment" | "aula-paused") =>
    (second: number, at: Sentence): void => {
      const message: PlayerMessage = { contract: CONTRACT, type, second, at };
      parent.postMessage(message, "*");
    };
  return { commented: send("aula-comment"), paused: send("aula-paused") };
}

/** The web app of aula-cloud around the full player. */
export interface WebApp {
  /** The mode of the web app: light or dark. */
  readonly mode: PageModeSource;
  /** Tells the web app that a person pressed the comment button at video second `second`, in the
   * sentence `at`. */
  commented(second: number, at: Sentence): void;
  /** Calls `go` with each sentence that the web app moves to. */
  onGo(go: (at: Sentence) => void): void;
}

/** The web app that shows the window `page` in its frame, from its origin. The page listens at once, because
 * the web app can send a mode before the host data gives that origin: only a message of the parent window from
 * that origin counts. It also reads the first mode at once: the first draw of the player writes the root. */
export function webAppOf(page: Pick<Window, "parent" | "document" | "addEventListener">): (origin: string) => WebApp {
  let mode: PageMode = page.document.documentElement.getAttribute("data-mode") === "dark" ? "dark" : "light";
  /** The messages before the origin is known. */
  const early: MessageEvent[] = [];
  let hear = (event: MessageEvent): void => {
    early.push(event);
  };
  page.addEventListener("message", (event) => {
    if (event.source === page.parent) hear(event);
  });
  return (origin) => {
    let show: ((mode: PageMode) => void) | null | undefined = null;
    let go: ((at: Sentence) => void) | null | undefined = null;
    hear = (event) => {
      const message = event.origin === origin ? readPageMessage(event.data) : null;
      if (message?.type === "aula-mode") {
        mode = message.mode;
        show?.(mode);
      }
      if (message?.type === "aula-go") go?.(message.at);
    };
    for (const event of early) hear(event);
    return {
      mode: {
        ofHost: true,
        watch: (shown) => {
          show = shown;
          shown(mode);
        },
      },
      commented: (second, at) => {
        const message: PlayerMessage = { contract: CONTRACT, type: "aula-comment", second, at };
        page.parent.postMessage(message, origin);
      },
      onGo: (move) => {
        go = move;
      },
    };
  };
}
