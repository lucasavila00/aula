// The browser, behind one interface (#1049): the UI loop (ui.ts) does each effect of the state
// (state.ts) only through a `UiEdge`. Tests give a plain fake.

import type { SettingStore } from "../settings.ts";
import type { UiDom } from "./render.ts";
import type { FocusTarget } from "./state.ts";

export interface UiEdge {
  /** The store of the kept settings: the page's `localStorage`. */
  settings: SettingStore;
  /** Moves the focus to `target`. */
  focus(target: FocusTarget): void;
  /** Sets the output volume, from 0 to 1. */
  volume(level: number): void;
  /** Puts the player in full screen, or takes it out. */
  fullscreen(): void;
  /** Opens the dialog of the voices. */
  voices(): void;
}

/** The full screen API of the document. */
export type FullscreenDocument = Pick<Document, "fullscreenElement" | "exitFullscreen">;

/** The edge of the page on `dom`: `settings` is its `localStorage`. The page gives the output of the
 * sound (`volume`) and the dialog of the voices (`voices`). */
export function browserEdge(
  document: FullscreenDocument,
  dom: UiDom,
  settings: SettingStore,
  page: Pick<UiEdge, "volume" | "voices">,
): UiEdge {
  return {
    settings,
    focus: (target) => {
      (target === "settings" ? dom.settings : dom.items.get(target))?.focus();
    },
    // The effect runs in the click: a request in a click that the browser allows does not fail.
    fullscreen: () => {
      void (document.fullscreenElement ? document.exitFullscreen() : dom.player.requestFullscreen());
    },
    volume: page.volume,
    voices: page.voices,
  };
}
