// The messages between a player in a frame and the page that shows it (docs/contracts/build-play.md).
//
// The handler of the events of the player (ADR 43) sends a message when a file did not load. That page
// decides what to do. The player waits for no answer, and shows its error. The first message, `aula-started`, comes from the
// inline script of the page (splash/markup.ts): these modules can load late.
//
// In a card where a person can write, the lite player has `card`: it shows the write button, and it says where a person
// pressed it and where the video paused. In each card, the aula button asks the card to open the page of the full video.
//
// On a page of the web app of aula-cloud, the full player also has `webApp` (ADR 53): it has the mode of the web
// app, it shows the write button when a person can write on the video, it says where a person pressed it and which view shows, it
// shows the playlist of the video, it says when a person opened another video of it, and it moves to a paragraph when the web app
// asks for it.

import {
  type ListedVideo,
  type PageMode,
  type PlayerMessage,
  readPageMessage,
  type Paragraph,
  type ShownView,
  type VideoPlaylist,
  type Writing,
} from "aula-contract";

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
  /** What the person writes. */
  readonly takes: Writing;
  /** Tells the card that a person pressed the write button in the paragraph `at`. */
  readonly pressed: (at: Paragraph) => void;
  /** Tells the card that the video paused there. */
  paused(at: Paragraph): void;
  /** Tells the card the voice of the viewer (`shownVoice` of ui/state.ts). */
  narrated(narrator: string): void;
}

/** The card in the window `parent`, where a person writes `takes`. Its origin is opaque or of the chat app, and the player cannot know it: the
 * target is `*`, and a message has no secret. */
export function cardOf(parent: Pick<Window, "postMessage">, takes: Writing): Card {
  const send = (message: PlayerMessage): void => parent.postMessage(message, "*");
  return {
    takes,
    pressed: (at) => send({ type: "aula-write", at }),
    paused: (at) => send({ type: "aula-paused", at }),
    narrated: (narrator) => send({ type: "aula-narrator", narrator }),
  };
}

/** The page of the full video, for a small player. A URL: the aula button is a link to it. A function: a card is around the
 * player, and only the card knows the page, so a press of the button calls the function. */
export type FullVideo = string | (() => void);

/** Asks the card in the window `parent` to open the page of the full video. The frame of a card opens no window. */
export function openInCard(parent: Pick<Window, "postMessage">): void {
  const message: PlayerMessage = { type: "aula-open" };
  parent.postMessage(message, "*");
}

/** The web app of aula-cloud around the full player. */
export interface WebApp {
  /** The mode of the web app: light or dark. */
  readonly mode: PageModeSource;
  /** Tells the web app that a person pressed the write button in the paragraph `at`. */
  readonly pressed: (at: Paragraph) => void;
  /** Calls `take` when a person can write on the video, with what they write. */
  onTakes(take: (what: Writing) => void): void;
  /** Calls `take` with the playlist of the video. */
  onPlaylist(take: (playlist: VideoPlaylist<ListedVideo>) => void): void;
  /** Tells the web app the voice of the viewer (`shownVoice` of ui/state.ts). */
  narrated(narrator: string): void;
  /** Tells the web app the view that shows. */
  viewed(view: ShownView): void;
  /** Tells the web app that the player shows the video `localId` of the last `onPlaylist` now. */
  opened(localId: string): void;
  /** Calls `go` with each paragraph that the web app moves to. */
  onGo(go: (at: Paragraph) => void): void;
}

/** `playlist` with the full URL of each link: the frame can have another origin than the web app at `origin`. */
function atApp({ title, videos, after }: VideoPlaylist<ListedVideo>, origin: string): VideoPlaylist<ListedVideo> {
  const full = (one: ListedVideo): ListedVideo => ({ ...one, link: new URL(one.link, origin).href });
  return {
    title,
    videos: videos.map(full),
    after: after.type === "end" ? after : { ...after, next: full(after.next) },
  };
}

/** The web app that shows the window `page` in its frame, from the origin `origin`: only a message of the parent window from
 * that origin counts. It also reads the first mode at once: the first draw of the player writes the root. */
export function webAppOf(page: Pick<Window, "parent" | "document" | "addEventListener">, origin: string): WebApp {
  let mode: PageMode = page.document.documentElement.getAttribute("data-mode") === "dark" ? "dark" : "light";
  let show: ((mode: PageMode) => void) | null | undefined = null;
  let go: ((at: Paragraph) => void) | null | undefined = null;
  let takes: Writing | null | undefined = null;
  let take: ((what: Writing) => void) | null | undefined = null;
  let playlist: VideoPlaylist<ListedVideo> | null | undefined = null;
  let takePlaylist: ((playlist: VideoPlaylist<ListedVideo>) => void) | null | undefined = null;
  page.addEventListener("message", (event) => {
    if (event.source !== page.parent || event.origin !== origin) return;
    const message = readPageMessage(event.data);
    if (message?.type === "aula-mode") {
      mode = message.mode;
      show?.(mode);
    }
    if (message?.type === "aula-go") go?.(message.at);
    if (message?.type === "aula-takes") {
      takes = message.what;
      take?.(takes);
    }
    if (message?.type === "aula-playlist") {
      playlist = atApp(message.playlist, origin);
      takePlaylist?.(playlist);
    }
  });
  const send = (message: PlayerMessage): void => page.parent.postMessage(message, origin);
  return {
    mode: {
      ofHost: true,
      watch: (shown) => {
        show = shown;
        shown(mode);
      },
    },
    pressed: (at) => send({ type: "aula-write", at }),
    onTakes: (taken) => {
      take = taken;
      if (takes != null) taken(takes);
    },
    onPlaylist: (taken) => {
      takePlaylist = taken;
      if (playlist != null) taken(playlist);
    },
    narrated: (narrator) => send({ type: "aula-narrator", narrator }),
    viewed: (view) => send({ type: "aula-view", view }),
    opened: (localId) => send({ type: "aula-video", localId }),
    onGo: (move) => {
      go = move;
    },
  };
}
