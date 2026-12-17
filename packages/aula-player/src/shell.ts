// What the app gives the React part of the page (#1281): the player is one island of TypeScript on
// the DOM (view.ts), and React renders the rest (src/pages/): the side column, the article, and
// the settings menu and its dialogs in the player box (a portal). The
// island keeps what the side column shows in a store of TanStack Store, and React reads it with
// `useSelector` of `@tanstack/react-store`. The page gives React one bag of DIY capabilities
// (`PageCapability`), and each component takes the capabilities that it uses as its `capabilities`
// prop. React sends the viewer's events back to the app through them. A value
// that changes on each frame (the seek bar, the clock) stays in the island: the store changes only
// when the current chapter, block or word changes.

import type { Readable } from "@tanstack/store";

import type { Capability } from "@beff/diy";

import type { Voice } from "@beff/aula";
import type { EngineModulesCapability, SitePaths } from "aula-engine";
import type { Listing, TimelineChapter, UiStrings } from "aula-site";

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
  /** The paths of the site (`SiteBundle.paths`): the Markdown link of a video is there. Null
   * while the site bundle loads, and on a page with no site bundle. */
  paths: SitePaths | null | undefined;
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
}

export const SIDE_START: SideState = {
  site: "",
  listing: null,
  paths: null,
  chosen: null,
  error: null,
  chapters: [],
  duration: 0,
  transcript: [],
  paragraphs: [],
  notice: null,
  current: { chapter: -1, block: -1, word: -1 },
  busy: null,
};

/** The parts of the page that React renders into: `main`, where the views and the side column
 * go beside the player, and the player box (`.player`), where the settings menu and its dialogs go
 * with a portal, so they show in full screen. */
export type MountsCapability = Capability<"mounts", { main: HTMLElement; player: HTMLElement }>;
/** The strings of the page in the language of its root, resolved from its hosts. */
export type StringsCapability = Capability<"strings", UiStrings>;
/** What the side column shows: the island writes it. */
export type SideCapability = Capability<"side", Readable<SideState>>;
/** The UI state of the controls (src/ui/), which the island writes, and the events of the viewer
 * for it: a click or a key on a tab, a click on the playlist box, a pick in the settings menu. */
export type UiCapability = Capability<"ui", { state: Readable<UiState>; send(event: UiEvent): void }>;
/** The player: `choose` plays the video that the viewer clicked, and `seek` plays from the chapter,
 * the block or the word that the viewer clicked. */
export type PlaybackCapability = Capability<"playback", { choose(name: string): void; seek(seconds: number): void }>;
/** The stills of the paragraphs of the articles and the thumbnails of the lists (stills.ts). */
export type StillsCapability = Capability<"getStills", () => Pick<Stills, "revision" | "still" | "thumbnail">>;
/** The slides of the videos (slides.ts): their chapters and the live painting of the slide. */
export type SlidesCapability = Capability<"getSlides", () => Slides>;
/** The view of the URL shows its content: the loading splash goes. */
export type SplashCapability = Capability<"splash", { settled(): void }>;
/** The build tag of the Info dialog: the aula and aula-voice versions of the page, the commit of a
 * Pages build ("" outside one), and the voice that speaks the video (null before its first build). */
export type BuildTagCapability = Capability<
  "build",
  { tag: string; commit: string; voice: Readable<Voice | null | undefined> }
>;
/** Calls `listener` after each change of the files of the site (`aula web`). */
export type ChangesCapability = Capability<"changes", { changed(listener: () => void): void }>;

/** The capabilities of the page: the island and what the app gives (`Page.shell` of view.ts). */
export type PageCapability =
  | MountsCapability
  | StringsCapability
  | SideCapability
  | UiCapability
  | PlaybackCapability
  | StillsCapability
  | SlidesCapability
  | SplashCapability
  | BuildTagCapability
  | ChangesCapability
  | EngineModulesCapability;
