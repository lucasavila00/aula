// What the app gives the React part of the page (#1281): the player is one island of TypeScript on
// the DOM (view.ts), and React renders the rest (src/pages/): the side column, the article, and
// the settings menu and its dialogs in the player box (a portal). The
// island keeps what the side column shows in a store of TanStack Store, and React reads it with
// `useSelector` of `@tanstack/react-store`. The page gives React one object of props (`Shell`), and
// each component takes the parts that it uses as its `shell` prop. React sends the viewer's events
// back to the app through them. A value
// that changes on each frame (the seek bar, the clock) stays in the island: the store changes only
// when the current chapter, block or word changes.

import type { Readable } from "@tanstack/store";
import type { ListedVideo, VideoPlaylist } from "aula-contract";

import type { BuildFacts } from "./build-facts.ts";
import type { Listing } from "aula-engine";
import type { NextPicture } from "./saved/protocol.ts";
import type { TimelineChapter } from "./saved/state.ts";
import type { UiStrings } from "./ui-catalog/index.ts";

import type { Transcribed } from "./player.ts";
import type { Router } from "./route.ts";
import type { Slides } from "./slides.ts";
import type { Stills } from "./stills.ts";
import type { UiEvent, UiState } from "./ui/state.ts";
import type { ShownAfter } from "./video-playlist.ts";

/** What the side column shows: the island writes it. */
export interface SideState {
  /** What the site lists: null while it loads. */
  listing: Listing | null | undefined;
  /** The chosen video: the player plays it, and the title block names it. */
  chosen: string | null | undefined;
  /** The playlist of the chosen video: the side column shows it. Null: none. */
  playlist: Pick<VideoPlaylist<ListedVideo>, "title" | "videos"> | null | undefined;
  /** The video that the viewer clicked, while the page gets what plays it. Null: none. */
  opening: string | null | undefined;
  /** What comes after the chosen video: the end screen shows it. Null: nothing. */
  after: ShownAfter | null | undefined;
  /** The error of a clip that shows under the title block. */
  error: string | null | undefined;
  /** The chapters of the chosen video and its length. */
  chapters: readonly TimelineChapter[];
  duration: number;
  /** The chapters of the transcript. */
  transcript: readonly Transcribed[];
  /** The text of each paragraph of each chapter of the chosen video, by chapter index (the title
   * card first, with none): the article shows them (#1283). Empty before the times of the video came. */
  paragraphs: readonly string[][];
  /** The text of the chosen video as Markdown (`VideoState.markdown`): the article shows it in its
   * Markdown view. Empty before the times of the video came. */
  markdown: string;
  /** The text of the notice of the chosen video (the notice of the voice and of the theme):
   * the title block shows it under the title, and the article at its top. Null: none. */
  notice: string | null | undefined;
  /** The chapter at the position, the caption block at the position (-1: none) and its word at the
   * position (-1: none). */
  current: { chapter: number; block: number; word: number };
  /** The chapter that the loading indicator waits for: its row has a ring. Null: none. */
  busy: number | null | undefined;
}

export const SIDE_START: SideState = {
  listing: null,
  chosen: null,
  playlist: null,
  opening: null,
  after: null,
  error: null,
  chapters: [],
  duration: 0,
  transcript: [],
  paragraphs: [],
  markdown: "",
  notice: null,
  current: { chapter: -1, block: -1, word: -1 },
  busy: null,
};

/** What the app gives the React part of the page, as props: the island (`Page.shell` of view.ts)
 * and the app. Each component takes the parts that it uses (`Pick<Shell, …>`) as its `shell`
 * prop. */
export interface Shell {
  /** The parts of the page that React renders into: `main`, where the views and the side column go
   * beside the player, the player box (`.player`), where the settings menu goes, and the box of the
   * dialogs in it (`.dialogs`), so that the menu and the dialogs show in full screen. */
  mounts: { main: HTMLElement; player: HTMLElement; dialogs: HTMLElement };
  /** The strings of the page in the language of its project, resolved from its hosts. */
  strings: UiStrings;
  /** What the side column shows: the island writes it. */
  side: Readable<SideState>;
  /** The UI state of the controls (src/ui/), which the island writes, and the events of the viewer
   * for it: a tab, the Markdown or a chapter of the article, a pick in the settings menu, a dialog that closes. */
  ui: { state: Readable<UiState>; send(event: UiEvent): void };
  /** The player: `choose` plays the video that the viewer clicked, and `seek` plays from the
   * chapter, the block or the word that the viewer clicked. */
  playback: { choose(name: string): void; seek(seconds: number): void };
  /** The stills of the paragraphs of the articles (stills.ts). */
  stills: () => Stills;
  /** The slides of the videos (slides.ts): their chapters and the live painting of the slide. */
  slides: () => Slides;
  /** Paints the picture of `next`, the next video, `width` pixels wide. Null: its files did not load. */
  picture: (next: ListedVideo, width: number) => Promise<NextPicture | null | undefined>;
  /** The view of the URL shows its content: the loading splash goes. */
  splash: { settled(): void };
  /** What made the player, in the Info dialog. */
  build: BuildFacts;
}

/** The React part of the page, when its code is there and it shows. */
export interface ReactPart {
  /** The URL of the page: a move of the viewer changes it. */
  router: Router;
  /** React shows the state that the island wrote, now: the elements of that state are in the DOM. */
  commit(): void;
}

/** Loads the code of the React part and shows it, with the props `shell`. The page of a video
 * calls it after its first picture, or when the viewer opens a menu or a dialog; each other page at once (app.ts). */
export type LoadReact = (shell: Shell) => Promise<ReactPart>;
