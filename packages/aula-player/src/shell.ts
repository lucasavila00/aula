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

import type { Listing } from "aula-engine";
import type { TimelineChapter } from "aula-project";
import type { UiStrings } from "./ui-catalog/index.ts";

import type { ShownDiagnostic } from "./build/protocol.ts";
import type { Transcribed } from "./player.ts";
import type { Router } from "./route.ts";
import type { Slides } from "./slides.ts";
import type { Stills } from "./stills.ts";
import type { UiEvent, UiState } from "./ui/state.ts";

/** What the side column shows: the island writes it. */
export interface SideState {
  /** What the site lists: null while it loads. */
  listing: Listing | null | undefined;
  /** The chosen video: the player plays it, and the title block names it. */
  chosen: string | null | undefined;
  /** The error that shows under the title block, with the text of each diagnostic (the build
   * worker's `shown` diagnostics). */
  error: { message: string; diagnostics: readonly ShownDiagnostic[] } | null | undefined;
  /** The chapters of the chosen video and its length. */
  chapters: readonly TimelineChapter[];
  duration: number;
  /** The chapters of the transcript. */
  transcript: readonly Transcribed[];
  /** The text of each paragraph of each chapter of the chosen video, by chapter index (the title
   * card first, with none), as the build gives them (`BuildState.paragraphs`): the article shows
   * them (#1283). Empty before the build loads the video. */
  paragraphs: readonly string[][];
  /** The text of the chosen video as Markdown (`BuildState.markdown`): the article shows it in its
   * Markdown view. Empty before the build loads the video. */
  markdown: string;
  /** The text of the notice of the chosen video (the notice of the voice and of the theme, as the build gives it):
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
  /** The strings of the page in the language of its repository, resolved from its hosts. */
  strings: UiStrings;
  /** What the side column shows: the island writes it. */
  side: Readable<SideState>;
  /** The UI state of the controls (src/ui/), which the island writes, and the events of the viewer
   * for it: a tab, the Markdown or a chapter of the article, a pick in the settings menu, a dialog that closes. */
  ui: { state: Readable<UiState>; send(event: UiEvent): void };
  /** The player: `choose` plays the video that the viewer clicked, and `seek` plays from the
   * chapter, the block or the word that the viewer clicked. */
  playback: { choose(name: string): void; seek(seconds: number): void };
  /** The stills of the paragraphs of the articles and the thumbnails of the lists (stills.ts). */
  stills: () => Pick<Stills, "still" | "thumbnail">;
  /** The slides of the videos (slides.ts): their chapters and the live painting of the slide. */
  slides: () => Slides;
  /** The view of the URL shows its content: the loading splash goes. */
  splash: { settled(): void };
  /** The voice that speaks the video, in the Info dialog (null before its first build). */
  build: { voice: Readable<string | null | undefined> };
}

/** The React part of the page, when its code is there and it shows. */
export interface ReactPart {
  /** The URL of the page: a move of the viewer changes it. */
  router: Router;
  /** React shows the state that the island wrote, now: the elements of that state are in the DOM. */
  commit(): void;
}

/** Loads the code of the React part and shows it, with the props `shell`. The page of a prebuilt video
 * calls it after its first picture, or when the viewer opens a menu or a dialog; each other page at once (app.ts). */
export type LoadReact = (shell: Shell) => Promise<ReactPart>;
