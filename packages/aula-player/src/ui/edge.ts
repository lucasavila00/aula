// The browser, behind one interface (#1049): the UI loop (ui.ts) does each effect of the state
// (state.ts) only through a `UiEdge`. Tests give a plain fake.

import type { BedMix } from "aula-engine";

import { fillScreen, type LockWindow } from "../fill-screen.ts";
import type { SettingStore, Speed } from "../settings.ts";
import type { UiDom } from "./render.ts";
import type { FocusTarget } from "./state.ts";

/** What the app gives the page: the store of the kept settings (the page's `localStorage`), the
 * voice, the speed, and the mix of the music. */
export interface Outside {
  settings: SettingStore;
  /** The player waits for the first sound of the voice `voice` at its place. */
  expect(voice: string): void;
  /** The video plays the voice `voice`, from the place that plays. */
  useVoice(voice: string): void;
  /** The video plays at `speed` (#1151). */
  useSpeed(speed: Speed): void;
  /** The music plays with the mix `mix` (#1115). */
  useMix(mix: BedMix): void;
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
  /** Opens the video `name` and plays it, as a click on it does. */
  choose(name: string): void;
}

/** The full screen API of the document, the element with the focus, and its window. */
export type FullscreenDocument = Pick<Document, "fullscreenElement" | "exitFullscreen" | "activeElement"> & {
  defaultView: LockWindow | null | undefined;
};

/** The edge of the page on `dom`, with what the app gives (`outside`). The page gives the output of
 * the sound (`volume`), its timers (`after`), and the focus in the player (`focus`): React renders the
 * settings menu (src/pages/settings.tsx), and the page moves the focus there after React commits the new
 * state (`focusPlayer` of view.ts). */
export function browserEdge(
  document: FullscreenDocument,
  dom: UiDom,
  outside: Outside,
  page: Pick<UiEdge, "volume" | "after" | "now" | "toggle" | "jump" | "focus" | "choose">,
): UiEdge {
  return {
    settings: outside.settings,
    focus: page.focus,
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
    choose: page.choose,
    blur: () => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && dom.player.contains(focused)) focused.blur();
    },
    expect: (voice) => {
      outside.expect(voice);
    },
    useVoice: (voice) => {
      outside.useVoice(voice);
    },
    useSpeed: (speed) => {
      outside.useSpeed(speed);
    },
    useMix: (mix) => {
      outside.useMix(mix);
    },
  };
}
