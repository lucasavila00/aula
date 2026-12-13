// What the app gives the React part of the page (#1281): the player is one island of TypeScript on
// the DOM (view.ts), and React renders the rest (src/pages/): the side column, the article, and
// the settings menu and its dialogs in the player box (a portal). The
// island keeps what the side column shows in a store of TanStack Store, and React reads it with
// `useSelector` of `@tanstack/react-store`; React sends the viewer's events back to the app through `Shell`. A value
// that changes on each frame (the seek bar, the clock) stays in the island: the store changes only
// when the current chapter, block or word changes.

import type { Readable } from "@tanstack/store";

import type { Voice } from "@beff/aula-core";
import type { Subtitle, TimelineChapter, Video } from "@beff/aula-video";

import type { ShownDiagnostic } from "./build/protocol.ts";
import type { Transcribed } from "./player.ts";
import type { Slides } from "./slides.ts";
import type { Stills } from "./stills.ts";
import type { FocusTarget, UiEvent, UiState } from "./ui/state.ts";
import type { UiStrings } from "@beff/aula-video";

/** The targets of the focus that are in the side column: React moves the focus there after it
 * shows the new state. */
export type SideFocus = Extract<FocusTarget, "playlist" | "current video" | `tab:${string}`>;

/** True when the focus target `target` is in the side column. */
export const isSideFocus = (target: FocusTarget): target is SideFocus =>
  target === "playlist" || target === "current video" || target.startsWith("tab:");

/** What the side column shows: the island writes it. */
export interface SideState {
  /** The title of the site: the name of the series in the header of the playlist box. */
  site: string;
  /** The list of videos: null while it loads. */
  videos: readonly Video[] | null | undefined;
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
  /** The text of the notice of the chosen video (`theme.picture.notice`), as the build gives it:
   * the title block shows it under the title, and the article at its top. Null: none. */
  notice: string | null | undefined;
  /** The chapter at the position, the caption block at the position (-1: none) and its word at the
   * position (-1: none). */
  current: { chapter: number; block: number; word: number };
  /** The chapter that the loading indicator waits for: its row has a ring. Null: none. */
  busy: number | null | undefined;
  /** The last request to move the focus into the side column: a new `id` is a new request. */
  focus: { target: SideFocus; id: number } | null | undefined;
}

export const SIDE_START: SideState = {
  site: "",
  videos: null,
  chosen: null,
  error: null,
  chapters: [],
  duration: 0,
  transcript: [],
  paragraphs: [],
  notice: null,
  current: { chapter: -1, block: -1, word: -1 },
  busy: null,
  focus: null,
};

/** All the caption blocks of `transcript`, in order: a block of a chapter with no times is null.
 * The index of a block here is its index in `SideState.current`. */
export const transcriptBlocks = (transcript: readonly Transcribed[]): (Subtitle | null | undefined)[] =>
  transcript.flatMap((chapter): (Subtitle | null | undefined)[] => [
    ...(chapter.blocks ?? chapter.texts.map(() => null)),
  ]);

/** The build tag of the Info dialog (build-tag.ts): the aula and aula-voice versions this page
 * was built with, and the commit of a Pages build ("" outside one). */
interface BuildTag {
  tag: string;
  commit: string;
}

/** The app, as the React part of the page sees it. */
export interface Shell {
  /** The `main` element of the page: the player is in it, and React renders the views and the side
   * column beside it. */
  main: HTMLElement;
  /** The player box (`.player`): the container element of the settings menu and its dialogs
   * (pages/settings.tsx puts them there with a portal, so they show in full screen). */
  player: HTMLElement;
  /** The build tag of the Info dialog, from the build of the page. */
  buildTag: BuildTag;
  /** The strings of the page in the language of its root (#1459), resolved from its hosts. */
  strings: UiStrings;
  /** The voice that speaks the video, for the build tag of the Info dialog: null before its
   * first build. */
  playingVoice: Readable<Voice | null | undefined>;
  /** The last request to move the focus in the player (a menu item, the current voice of its
   * dialog, the context menu, or the settings button): a new `id` is a new request. */
  playerFocus: Readable<{ target: FocusTarget; id: number } | null | undefined>;
  side: Readable<SideState>;
  /** The UI state of the controls (src/ui/): the one store of it, which the island writes. The side
   * column reads the tab, the playlist box and the number of videos; the settings menu and its
   * dialogs (pages/settings.tsx) read the menu, the settings and the dialogs. */
  ui: Readable<UiState>;
  /** Gives `event` to the UI state: a click or a key on a tab, a click on the playlist box. */
  send(event: UiEvent): void;
  /** The viewer clicked the video `name` in the list of the player: it plays there. */
  choose(name: string): void;
  /** The viewer clicked a chapter, a block or a word: the player plays from `seconds`. */
  seek(seconds: number): void;
  /** The stills of the paragraphs of the articles (stills.ts, #1265). */
  stills: Pick<Stills, "revision" | "still">;
  /** The slides of the videos (slides.ts, #1262): their chapters' scenes and text scenes,
   * and the live painting of the current slide. */
  slides: Slides;
  /** The view of the URL shows its content: the loading splash goes. */
  settled(): void;
  /** Calls `listener` after each change of the files of the site (`aula web`). */
  changed(listener: () => void): void;
}
