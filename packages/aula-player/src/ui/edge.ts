// The browser, behind one interface (#1049): the UI loop (ui.ts) does each effect of the state
// (state.ts) only through a `UiEdge`. Tests give a plain fake.

import type { Either } from "aula-engine";
import type { Tuning } from "aula-project";
import type { VoiceChoice } from "aula-voice";

import { fillScreen, type LockWindow } from "../fill-screen.ts";
import type { SettingStore, Speed } from "../settings.ts";
import { isSideFocus, type SideFocus } from "../shell.ts";
import type { UiDom } from "./render.ts";
import type { FocusTarget } from "./state.ts";

/** The voice of the app: the player, the build and the downloads of the voices (app.ts). */
interface VoiceEdge {
  /** Downloads and checks the files of `voice`. Its Left is what failed: the file and the
   * cause. */
  prepare(voice: string, signal: AbortSignal): Promise<Either<string, void>>;
  /** Stops the indicator of the load of a voice. */
  cancelLoad(): void;
  /** The player waits for the first sound of `voice` at its place; null: it waits no more. */
  expect(voice: string | null | undefined): void;
  /** The build makes the video again with `choice`, from the place that plays. */
  useVoice(choice: VoiceChoice): void;
  /** The load of a voice failed (#1315): the app stops, and the error screen shows `message`. */
  crash(message: string): void;
}

/** What the app gives the page: the store of the kept settings (the page's `localStorage`), the
 * voice, the speed, and the pauses and the mix. */
export interface Outside extends VoiceEdge {
  settings: SettingStore;
  /** The player and the build play at `speed` (#1151). */
  useSpeed(speed: Speed): void;
  /** The build makes the video again with the pauses and the mix `tuning` (#1115), from the place
   * that plays. */
  useTuning(tuning: Tuning): void;
}

export interface UiEdge extends Outside {
  /** Moves the focus to `target`. */
  focus(target: FocusTarget): void;
  /** Sets the output volume, from 0 to 1. */
  volume(level: number): void;
  /** Puts the player in full screen, or takes it out. True when full screen started, but the
   * screen did not turn to landscape (fill-screen.ts). */
  fullscreen(): Promise<boolean>;
  /** Calls `then` after `ms` milliseconds: the time of a toast, or of the controls. */
  after(ms: number, then: () => void): void;
  /** The time now, in milliseconds (`performance.now()`). */
  now(): number;
  /** The player plays or pauses. */
  toggle(): void;
  /** The player jumps `seconds` from its position, inside the video. */
  jump(seconds: number): void;
  /** The focus leaves the controls. */
  blur(): void;
}

/** The full screen API of the document, the element with the focus, and its window. */
export type FullscreenDocument = Pick<Document, "fullscreenElement" | "exitFullscreen" | "activeElement"> & {
  defaultView: LockWindow | null | undefined;
};

/** The edge of the page on `dom`, with what the app gives (`outside`). The page gives the output of
 * the sound (`volume`), its timers (`after`), and the focus in the side column (`sideFocus`) and
 * in the player (`playerFocus`): React renders both (src/pages/side.tsx, src/pages/settings.tsx),
 * and the page moves the focus there after React commits the new state (`focusSide` and
 * `focusPlayer` of view.ts). */
export function browserEdge(
  document: FullscreenDocument,
  dom: UiDom,
  outside: Outside,
  page: Pick<UiEdge, "volume" | "after" | "now" | "toggle" | "jump"> & {
    sideFocus(target: SideFocus): void;
    playerFocus(target: FocusTarget): void;
  },
): UiEdge {
  return {
    settings: outside.settings,
    focus: (target) => {
      if (isSideFocus(target)) page.sideFocus(target);
      else page.playerFocus(target);
    },
    // The effect runs in the click: a request in a click that the browser allows does not fail.
    fullscreen: async () => {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return false;
      }
      await dom.player.requestFullscreen();
      const view = document.defaultView;
      return view == null ? false : fillScreen(view);
    },
    volume: page.volume,
    after: page.after,
    now: page.now,
    toggle: page.toggle,
    jump: page.jump,
    blur: () => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && dom.player.contains(focused)) focused.blur();
    },
    prepare: (voice, signal) => outside.prepare(voice, signal),
    cancelLoad: () => {
      outside.cancelLoad();
    },
    expect: (voice) => {
      outside.expect(voice);
    },
    useVoice: (choice) => {
      outside.useVoice(choice);
    },
    crash: (message) => {
      outside.crash(message);
    },
    useSpeed: (speed) => {
      outside.useSpeed(speed);
    },
    useTuning: (value) => {
      outside.useTuning(value);
    },
  };
}
