// The browser, behind one interface (#1049): the UI loop (ui.ts) does each effect of the state
// (state.ts) only through a `UiEdge`. Tests give a plain fake.

import type { Voice } from "@beff/aula-core";
import type { VoiceChoice } from "@beff/aula-project";

import type { SettingStore } from "../settings.ts";
import type { UiDom } from "./render.ts";
import type { FocusTarget } from "./state.ts";

/** The voice of the app: the player, the build and the downloads of the voices (app.ts). */
interface VoiceEdge {
  /** Downloads and checks the files of `voice`. It rejects with what failed: the file and the
   * cause. */
  prepare(voice: Voice, signal: AbortSignal): Promise<void>;
  /** Stops the indicator of the load of a voice. */
  cancelLoad(): void;
  /** The player waits for the first sound of `voice` at its place; null: it waits no more. */
  expect(voice: Voice | null): void;
  /** The build makes the video again with `choice`, from the place that plays. */
  useVoice(choice: VoiceChoice): void;
}

/** What the app gives the page: the store of the kept settings (the page's `localStorage`), and
 * the voice. */
export interface Outside extends VoiceEdge {
  settings: SettingStore;
}

export interface UiEdge extends Outside {
  /** Moves the focus to `target`. */
  focus(target: FocusTarget): void;
  /** Sets the output volume, from 0 to 1. */
  volume(level: number): void;
  /** Puts the player in full screen, or takes it out. */
  fullscreen(): void;
  /** Calls `then` after `ms` milliseconds: the time of a toast. */
  after(ms: number, then: () => void): void;
}

/** The full screen API of the document. */
export type FullscreenDocument = Pick<Document, "fullscreenElement" | "exitFullscreen">;

/** The edge of the page on `dom`, with what the app gives (`outside`). The page gives the output of
 * the sound (`volume`) and its timers (`after`). */
export function browserEdge(
  document: FullscreenDocument,
  dom: UiDom,
  outside: Outside,
  page: Pick<UiEdge, "volume" | "after">,
): UiEdge {
  return {
    settings: outside.settings,
    focus: (target) => {
      const element =
        target === "settings"
          ? dom.settings
          : target === "current voice"
            ? dom.voiceList.querySelector<HTMLElement>("[aria-current=true]")
            : dom.items.get(target);
      if (!element) throw new Error(`the page has no element for the focus target ${target}`);
      element.focus();
    },
    // The effect runs in the click: a request in a click that the browser allows does not fail.
    fullscreen: () => {
      void (document.fullscreenElement ? document.exitFullscreen() : dom.player.requestFullscreen());
    },
    volume: page.volume,
    after: page.after,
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
  };
}
