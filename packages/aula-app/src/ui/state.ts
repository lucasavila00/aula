// The UI state of the player (#1049): what the controls show, with no DOM, no browser and no time.
// `reduce` is the one place that changes it: an event in, the new state and the effects out. The
// render (render.ts) shows a state, and the loop (ui.ts) runs the effects through the edge
// (edge.ts). No field of the state is read back from the DOM.

import type { VoiceChoice } from "@beff/aula-project";

import type { CaptionSize, KeptCaptions } from "../parsers.ts";
import { SETTINGS } from "../settings.ts";

/** The panels of the settings menu: the main panel, and a submenu for each of its rows. */
export type Panel = "main" | "captions";

export interface UiState {
  /** The settings menu: closed, or open on a panel. A menu opens on its main panel. */
  menu: { open: false } | { open: true; panel: Panel };
  /** The captions: shown or not, and their size. */
  captions: KeptCaptions;
  /** The sound is muted. */
  muted: boolean;
  /** The value of the volume slider, from 0 to 1. */
  volume: number;
  /** The player's setting of the voice: the Narrator row shows when the page runs 2 voices or
   * more. */
  voices: VoiceChoice;
}

/** An item of the Captions submenu that sets the captions. */
type PickId = "show:on" | "show:off" | `size:${CaptionSize}`;

/** The stable id of an item of the settings menu: its `data-item` in the markup. */
export type ItemId = "narrator" | "captions" | "back" | PickId;

/** The items of each panel, in the order of the menu. */
const PANELS: Record<Panel, readonly ItemId[]> = {
  main: ["narrator", "captions"],
  captions: ["back", "show:off", "show:on", "size:small", "size:medium", "size:large"],
};

/** The captions after a click on each item of the Captions submenu: a pick of a size shows them. */
const PICKS: Record<PickId, (captions: KeptCaptions) => KeptCaptions> = {
  "show:on": ({ size }) => ({ on: true, size }),
  "show:off": ({ size }) => ({ on: false, size }),
  "size:small": () => ({ on: true, size: "small" }),
  "size:medium": () => ({ on: true, size: "medium" }),
  "size:large": () => ({ on: true, size: "large" }),
};

/** The ids of the items, in the order of the menu. */
export const ITEMS: readonly ItemId[] = [...PANELS.main, ...PANELS.captions];

/** True when `id` is the id of an item. */
export const isItem = (id: string): id is ItemId => ITEMS.some((item) => item === id);

/** The keys of the open menu that the state handles. Enter and Space click the item. */
export const MENU_KEYS = ["ArrowDown", "ArrowUp", "Home", "End", "ArrowRight", "ArrowLeft", "Escape", "Tab"] as const;
export type MenuKey = (typeof MENU_KEYS)[number];

export type UiEvent =
  // The viewer. An event carries the DOM facts that the rule needs (`at`: the item with the focus).
  | { type: "settings click" }
  | { type: "settings key"; key: "ArrowDown" | "ArrowUp" }
  | { type: "menu key"; key: MenuKey; at: ItemId | null }
  | { type: "menu click"; item: ItemId }
  | { type: "outside click" }
  | { type: "captions click" }
  | { type: "mute click" }
  | { type: "volume"; value: number }
  | { type: "fullscreen click" }
  // The app: the kept settings, read one time at the start, and the setting of the voice.
  | { type: "kept"; captions: KeptCaptions }
  | { type: "voice setting"; choice: VoiceChoice };

/** What can get the focus: the settings button, or an item of the menu. */
export type FocusTarget = "settings" | ItemId;

export type Effect =
  /** Keep the state's value of the setting (`writeSetting`). */
  | { kind: "keep"; setting: "captions" }
  /** Move the focus to `target`. */
  | { kind: "focus"; target: FocusTarget }
  /** Set the output volume. */
  | { kind: "volume"; level: number }
  /** Go into full screen, or out of it. */
  | { kind: "fullscreen" }
  /** Open the dialog of the voices. */
  | { kind: "voices" };

/** The result of an event: the new state, and the effects to do. */
export interface Step {
  state: UiState;
  effects: readonly Effect[];
}

/** The state before the app reads the kept settings: each setting at its default, the menu closed,
 * the sound on at full volume, and no voice to pick. */
export function start(): UiState {
  return {
    menu: { open: false },
    captions: SETTINGS.captions.default,
    muted: false,
    volume: 1,
    voices: { picked: null, runnable: [] },
  };
}

/** The items of the menu panel that shows, in order; none while the menu is closed. The Narrator
 * row shows only when the page runs 2 voices or more. */
export function items(state: UiState): readonly ItemId[] {
  if (!state.menu.open) return [];
  return PANELS[state.menu.panel].filter((item) => item !== "narrator" || state.voices.runnable.length > 1);
}

/** The output level of `state`: 0 when muted. */
export const level = (state: UiState): number => (state.muted ? 0 : state.volume);

/** No change. */
const same = (state: UiState): Step => ({ state, effects: [] });

/** The captions after the viewer changes them: the new state, and keep it. */
const captions = (state: UiState, value: KeptCaptions): Step => ({
  state: { ...state, captions: value },
  effects: [{ kind: "keep", setting: "captions" }],
});

/** The sound after the viewer changes it: the new state, and its output level. */
const sound = (state: UiState): Step => ({ state, effects: [{ kind: "volume", level: level(state) }] });

/** The menu open on `panel`, with the focus on the item that `to` picks from its items. */
const show = (state: UiState, panel: Panel, to: (shown: readonly ItemId[]) => ItemId | undefined): Step => {
  const next: UiState = { ...state, menu: { open: true, panel } };
  const target = to(items(next));
  return { state: next, effects: target === undefined ? [] : [{ kind: "focus", target }] };
};

/** The menu closed; `focus` gives the focus back to the settings button. The next open shows the
 * main panel. */
const close = (state: UiState, focus: boolean): Step => ({
  state: { ...state, menu: { open: false } },
  effects: focus ? [{ kind: "focus", target: "settings" }] : [],
});

/** The first and the last item. */
const first = (shown: readonly ItemId[]): ItemId | undefined => shown[0];
const last = (shown: readonly ItemId[]): ItemId | undefined => shown.at(-1);

/** The Captions submenu, with the focus on the checked item of "Show". */
const submenu = (state: UiState): Step => show(state, "captions", () => (state.captions.on ? "show:on" : "show:off"));

/** The main panel, with the focus on the row of the submenu. */
const back = (state: UiState): Step => show(state, "main", () => "captions");

/** The menu button rules of WAI-ARIA (APG) for a key in the open menu: Up, Down, Home and End move
 * the focus, and Up and Down wrap; Right on the Captions row opens its submenu; Left goes back to
 * the main panel; Escape closes the menu and gives the focus back to the settings button; Tab
 * closes it. `at` is the item with the focus. */
function menuKey(state: UiState, key: MenuKey, at: ItemId | null): Step {
  if (!state.menu.open) return same(state);
  const { panel } = state.menu;
  const index = at === null ? -1 : items(state).indexOf(at);
  /** The focus on the item `to` of the panel: -1 is the last. */
  const move = (to: number): Step => show(state, panel, (shown) => shown.at(to % shown.length));
  switch (key) {
    case "ArrowDown":
      return move(index + 1);
    case "ArrowUp":
      return move(index === -1 ? -1 : index - 1);
    case "Home":
      return move(0);
    case "End":
      return move(-1);
    case "ArrowRight":
      return at === "captions" ? submenu(state) : same(state);
    case "ArrowLeft":
      return panel === "main" ? same(state) : back(state);
    case "Escape":
      return close(state, true);
    case "Tab":
      return close(state, false);
    default:
      return key satisfies never;
  }
}

/** A click on the item `item` of the menu: the Narrator row opens the dialog of the voices (the
 * menu closes), the Captions row opens its submenu, "Back" goes back to the main panel, and the
 * items of the submenu set the captions. */
function menuClick(state: UiState, item: ItemId): Step {
  switch (item) {
    case "narrator":
      return { state: { ...state, menu: { open: false } }, effects: [{ kind: "voices" }] };
    case "captions":
      return submenu(state);
    case "back":
      return back(state);
    default:
      return captions(state, PICKS[item](state.captions));
  }
}

/** The one place that changes the state. Pure. The captions button and "Show" of the menu are one
 * setting. The settings button opens and closes the menu: a click (or Enter, Space) opens it on its
 * first row, Down on its first row and Up on its last row. A click out of the menu closes it. A
 * change of the volume turns the sound on. */
export function reduce(state: UiState, event: UiEvent): Step {
  switch (event.type) {
    case "settings click":
      return state.menu.open ? close(state, true) : show(state, "main", first);
    case "settings key":
      return show(state, "main", event.key === "ArrowUp" ? last : first);
    case "menu key":
      return menuKey(state, event.key, event.at);
    case "menu click":
      return menuClick(state, event.item);
    case "outside click":
      return state.menu.open ? close(state, false) : same(state);
    case "captions click":
      return captions(state, { ...state.captions, on: !state.captions.on });
    case "mute click":
      return sound({ ...state, muted: !state.muted });
    case "volume":
      return sound({ ...state, muted: false, volume: event.value });
    case "fullscreen click":
      return { state, effects: [{ kind: "fullscreen" }] };
    case "kept":
      return { state: { ...state, captions: event.captions }, effects: [] };
    case "voice setting":
      return { state: { ...state, voices: event.choice }, effects: [] };
    default:
      // A new event that `reduce` does not handle is a type error here.
      return event satisfies never;
  }
}
