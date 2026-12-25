// The messages between a player in a frame and the page that shows it (docs/contracts/build-play.md).
//
// The handler of the events of the player (ADR 43) sends a message when a file did not load. That page
// decides what to do. The player waits for no answer, and shows its error.
//
// In a card that takes a comment, the lite player has `card`: it says where a person pressed the comment button, and
// where the video paused.
//
// On a page of the web app of aula-cloud, the full player also has `webApp` (ADR 53): it has the mode of the web
// app, it shows the comment button when the web app takes a comment, it says where a person pressed it, and it moves to a
// paragraph when the web app asks for it.

import { type PageMode, type PlayerMessage, readPageMessage, type Paragraph } from "aula-engine/contract";

import type { PageHost } from "./host-data.ts";
import type { PageModeSource } from "./page-mode.ts";
import type { PlayerEventHandler } from "./player-events.ts";

/** The message that the file at the URL `url` did not load. The URL can have the token of a card: the
 * message has only the name of the file. */
const fileMissing = (url: string): PlayerMessage => ({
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
  /** Tells the card that a person pressed the comment button in the paragraph `at`. */
  readonly commented: (at: Paragraph) => void;
  /** Tells the card that the video paused there. */
  paused(at: Paragraph): void;
  /** Tells the card the voice of the viewer (`prebuiltVoice` of ui/state.ts). */
  narrated(narrator: string): void;
}

/** The card in the window `parent`. Its origin is opaque or of the chat app, and the player cannot know it: the
 * target is `*`, and a message has no secret. */
export function cardOf(parent: Pick<Window, "postMessage">): Card {
  const send = (message: PlayerMessage): void => parent.postMessage(message, "*");
  return {
    commented: (at) => send({ type: "aula-comment", at }),
    paused: (at) => send({ type: "aula-paused", at }),
    narrated: (narrator) => send({ type: "aula-narrator", narrator }),
  };
}

/** The web app of aula-cloud around the full player. */
export interface WebApp {
  /** The mode of the web app: light or dark. */
  readonly mode: PageModeSource;
  /** Tells the web app that a person pressed the comment button in the paragraph `at`. */
  readonly commented: (at: Paragraph) => void;
  /** Calls `take` when the web app takes a comment on the video. */
  onTakesComment(take: () => void): void;
  /** Tells the web app the voice of the viewer (`prebuiltVoice` of ui/state.ts). */
  narrated(narrator: string): void;
  /** Calls `go` with each paragraph that the web app moves to. */
  onGo(go: (at: Paragraph) => void): void;
}

/** The web app that shows the window `page` in its frame, from its origin. The page listens at once, because
 * the web app can send a mode before the host data gives that origin: only a message of the parent window from
 * that origin counts. It also reads the first mode at once: the first draw of the player writes the root. */
export function webAppOf(
  page: Pick<Window, "parent" | "document" | "addEventListener">,
): (host: Pick<PageHost, "app">) => WebApp {
  let mode: PageMode = page.document.documentElement.getAttribute("data-mode") === "dark" ? "dark" : "light";
  /** The messages before the origin is known. */
  const early: MessageEvent[] = [];
  let hear = (event: MessageEvent): void => {
    early.push(event);
  };
  page.addEventListener("message", (event) => {
    if (event.source === page.parent) hear(event);
  });
  return ({ app: origin }) => {
    let show: ((mode: PageMode) => void) | null | undefined = null;
    let go: ((at: Paragraph) => void) | null | undefined = null;
    let takesComment = false;
    let take: (() => void) | null | undefined = null;
    hear = (event) => {
      const message = event.origin === origin ? readPageMessage(event.data) : null;
      if (message?.type === "aula-mode") {
        mode = message.mode;
        show?.(mode);
      }
      if (message?.type === "aula-go") go?.(message.at);
      if (message?.type === "aula-takes-comment") {
        takesComment = true;
        take?.();
      }
    };
    for (const event of early) hear(event);
    const send = (message: PlayerMessage): void => page.parent.postMessage(message, origin);
    return {
      mode: {
        ofHost: true,
        watch: (shown) => {
          show = shown;
          shown(mode);
        },
      },
      commented: (at) => send({ type: "aula-comment", at }),
      onTakesComment: (taken) => {
        take = taken;
        if (takesComment) taken();
      },
      narrated: (narrator) => send({ type: "aula-narrator", narrator }),
      onGo: (move) => {
        go = move;
      },
    };
  };
}
