// What the app gives the React part of the page (#1281): the player is one island of TypeScript on
// the DOM (view.ts), and React renders the rest (src/pages/): the side column and the article. The
// island keeps what the side column shows in a store, and React reads it with
// `useSyncExternalStore`; React sends the viewer's events back to the app through `Shell`. A value
// that changes on each frame (the seek bar, the clock) stays in the island: the store changes only
// when the current chapter, block or word changes.

import type { Diagnostic } from "@beff/aula-core/text";
import type { PlayerTheme, Subtitle, TimelineChapter, Video } from "@beff/aula-video";

import type { Transcribed } from "./player.ts";
import type { FocusTarget, UiEvent, UiState } from "./ui/state.ts";

/** A value that changes, and the listeners of its changes. */
export interface Store<T> {
  get(): T;
  /** Calls `listener` after each change; the function that it returns removes it. */
  subscribe(listener: () => void): () => void;
}

/** A store that its owner changes with `set`. */
export class Box<T> implements Store<T> {
  private value: T;
  private readonly listeners = new Set<() => void>();

  constructor(value: T) {
    this.value = value;
  }

  get(): T {
    return this.value;
  }

  /** Sets the value, and tells each listener when it is a new value. */
  set(value: T): void {
    if (Object.is(value, this.value)) return;
    this.value = value;
    for (const listener of this.listeners) listener();
  }

  /** Sets the fields `change` of the value. */
  patch(this: Box<T & object>, change: Partial<T>): void {
    this.set({ ...this.value, ...change });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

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
  videos: readonly Video[] | null;
  /** The chosen video: the player plays it, and the title block names it. */
  chosen: string | null;
  /** The error that shows under the title block, with the text of each diagnostic. */
  error: { message: string; diagnostics: readonly Diagnostic[] } | null;
  /** The chapters of the chosen video and its length. */
  chapters: readonly TimelineChapter[];
  duration: number;
  /** The chapters of the transcript. */
  transcript: readonly Transcribed[];
  /** The chapter at the position, the caption block at the position (-1: none) and its word at the
   * position (-1: none). */
  current: { chapter: number; block: number; word: number };
  /** The chapter that the loading indicator waits for: its row has a ring. Null: none. */
  busy: number | null;
  /** The last request to move the focus into the side column: a new `id` is a new request. */
  focus: { target: SideFocus; id: number } | null;
}

export const SIDE_START: SideState = {
  site: "",
  videos: null,
  chosen: null,
  error: null,
  chapters: [],
  duration: 0,
  transcript: [],
  current: { chapter: -1, block: -1, word: -1 },
  busy: null,
  focus: null,
};

/** All the caption blocks of `transcript`, in order: a block of a chapter with no times is null.
 * The index of a block here is its index in `SideState.current`. */
export const transcriptBlocks = (transcript: readonly Transcribed[]): (Subtitle | null)[] =>
  transcript.flatMap((chapter): (Subtitle | null)[] => [...(chapter.blocks ?? chapter.texts.map(() => null))]);

/** The app, as the React part of the page sees it. */
export interface Shell {
  /** The `main` element of the page: the player is in it, and React renders the views and the side
   * column beside it. */
  main: HTMLElement;
  side: Store<SideState>;
  /** The UI state of the controls (src/ui/): the tab, the playlist box, the number of videos. */
  ui: Store<UiState>;
  /** Gives `event` to the UI state: a click or a key on a tab, a click on the playlist box. */
  send(event: UiEvent): void;
  /** The viewer clicked the video `name` in the list of the player: it plays there. */
  choose(name: string): void;
  /** The viewer clicked a chapter, a block or a word: the player plays from `seconds`. */
  seek(seconds: number): void;
  /** The article of the video `name` shows, with the fields `theme` of its theme: the page takes
   * its look before the build loads the video. */
  article(name: string, theme: PlayerTheme): void;
  /** The view of the URL shows its content: the loading splash goes. */
  settled(): void;
  /** Calls `listener` after each change of the files of the site (`aula web`). */
  changed(listener: () => void): void;
}
