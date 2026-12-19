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
import type { TopBarData } from "aula-ui";

import type { Listing, TimelineChapter } from "aula-site";
import type { UiStrings } from "./ui-catalog/index.ts";

import type { ShownDiagnostic } from "./build/protocol.ts";
import type { Transcribed } from "./player.ts";
import type { Slides } from "./slides.ts";
import type { Stills } from "./stills.ts";
import type { FocusTarget, UiEvent, UiState } from "./ui/state.ts";

/** The targets of the focus that are in the side column: the shell moves the focus there after
 * React shows the new state (`focusSide` of view.ts). */
export type SideFocus = Extract<FocusTarget, "playlist" | "current video" | `tab:${string}`>;

/** True when the focus target `target` is in the side column. */
export const isSideFocus = (target: FocusTarget): target is SideFocus =>
  target === "playlist" || target === "current video" || target.startsWith("tab:");

/** What the side column shows: the island writes it. */
export interface SideState {
  /** The title of the site. */
  site: string;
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
  /** The text of the chosen video as Markdown (`BuildState.markdown`): the article shows it at
   * `#markdown`. Empty before the build loads the video. */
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
  site: "",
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
  /** The parts of the page that React renders into: `top` (before `main`), where the host's top
   * bar goes, `main`, where the views and the side column go beside the player, and the player box
   * (`.player`), where the settings menu and its dialogs go with a portal, so they show in full
   * screen. The bar is outside `main` and the player box, so full screen hides it. */
  mounts: { top: HTMLElement; main: HTMLElement; player: HTMLElement };
  /** The top bar that the host gives the page (`page-data.ts`, `readHost` of services.ts), or null
   * when there is none: no meta element, a framed page, or a page without a host. */
  host: TopBarData | null | undefined;
  /** The strings of the page in the language of its repository, resolved from its hosts. */
  strings: UiStrings;
  /** What the side column shows: the island writes it. */
  side: Readable<SideState>;
  /** The UI state of the controls (src/ui/), which the island writes, and the events of the viewer
   * for it: a click or a key on a tab, a click on the playlist box, a pick in the settings menu. */
  ui: { state: Readable<UiState>; send(event: UiEvent): void };
  /** The player: `choose` plays the video that the viewer clicked, and `seek` plays from the
   * chapter, the block or the word that the viewer clicked. */
  playback: { choose(name: string): void; seek(seconds: number): void };
  /** The stills of the paragraphs of the articles and the thumbnails of the lists (stills.ts). */
  stills: () => Pick<Stills, "revision" | "still" | "thumbnail">;
  /** The slides of the videos (slides.ts): their chapters and the live painting of the slide. */
  slides: () => Slides;
  /** The view of the URL shows its content: the loading splash goes. */
  splash: { settled(): void };
  /** The build tag of the Info dialog: the aula and aula-voice versions of the page, the commit of
   * a Pages build ("" outside one), and the voice that speaks the video (null before its first
   * build). */
  build: { tag: string; commit: string; voice: Readable<string | null | undefined> };
  /** Calls `listener` after each change of the files of the site (`aula web`). */
  changes: { changed(listener: () => void): void };
}
