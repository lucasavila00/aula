// The UI state of the player (#1049): what the controls show, with no DOM, no browser and no time.
// `reduce` is the one place that changes it: an event in, the new state and the effects out. The
// render (render.ts) shows a state, and the loop (ui.ts) runs the effects through the edge
// (edge.ts). No field of the state is read back from the DOM.

import type { CaptionSize, KeptCaptions } from "../parsers.ts";
import { SETTINGS } from "../settings.ts";

export interface UiState {
  /** The captions: shown or not, and their size. */
  captions: KeptCaptions;
}

/** The stable id of an item of the settings menu: its `data-item` in the markup. */
export type ItemId = "show:on" | "show:off" | `size:${CaptionSize}`;

/** The captions after a click on each item of the Captions submenu: a pick of a size shows them. */
const PICKS: Record<ItemId, (captions: KeptCaptions) => KeptCaptions> = {
  "show:on": ({ size }) => ({ on: true, size }),
  "show:off": ({ size }) => ({ on: false, size }),
  "size:small": () => ({ on: true, size: "small" }),
  "size:medium": () => ({ on: true, size: "medium" }),
  "size:large": () => ({ on: true, size: "large" }),
};

/** True when `id` is the id of an item. */
export const isItem = (id: string): id is ItemId => Object.hasOwn(PICKS, id);

/** The ids of the items, in the order of the menu. */
export const ITEMS: readonly ItemId[] = Object.keys(PICKS).filter(isItem);

export type UiEvent =
  // The viewer.
  | { type: "captions click" }
  | { type: "menu click"; item: ItemId }
  // The app: the kept settings, read one time at the start.
  | { type: "kept"; captions: KeptCaptions };

export type Effect =
  /** Keep the state's value of the setting (`writeSetting`). */
  { kind: "keep"; setting: "captions" };

/** The state before the app reads the kept settings: each setting at its default. */
export function start(): UiState {
  return { captions: SETTINGS.captions.default };
}

/** The captions after the viewer changes them: the new state, and keep it. */
const captions = (state: UiState, value: KeptCaptions): { state: UiState; effects: readonly Effect[] } => ({
  state: { ...state, captions: value },
  effects: [{ kind: "keep", setting: "captions" }],
});

/** The one place that changes the state. Pure. The captions button and "Show" of the menu are one
 * setting. */
export function reduce(state: UiState, event: UiEvent): { state: UiState; effects: readonly Effect[] } {
  switch (event.type) {
    case "captions click":
      return captions(state, { ...state.captions, on: !state.captions.on });
    case "menu click":
      return captions(state, PICKS[event.item](state.captions));
    case "kept":
      return { state: { ...state, captions: event.captions }, effects: [] };
    default:
      // A new event that `reduce` does not handle is a type error here.
      return event satisfies never;
  }
}
