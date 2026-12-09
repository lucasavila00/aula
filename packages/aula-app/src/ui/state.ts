// The UI state of the player (#1049): what the controls show, with no DOM, no browser and no time.
// `reduce` is the one place that changes it: an event in, the new state and the effects out. The
// render (render.ts) shows a state, and the loop (ui.ts) runs the effects through the edge
// (edge.ts). No field of the state is read back from the DOM.

import { NARRATORS, type Voice } from "@beff/aula-core";
import { VOICES } from "@beff/aula-narration";
import { effectiveVoice, type VoiceChoice } from "@beff/aula-project";

import type { CaptionSize, KeptCaptions } from "../parsers.ts";
import { type KeptNarrator, SETTINGS } from "../settings.ts";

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
  /** The player's setting of the voice (#934): the picked voice (null: "Use recommended"), and the
   * voices that this page can run. The Narrator row shows when the page runs 2 voices or more. */
  voices: VoiceChoice;
  /** The dialog of the voices shows. */
  dialog: boolean;
  /** The voice that the video recommends, as the build said last. */
  recommended: Voice;
  /** The video that the build watches, and the voice that its project recommends: null before the
   * build loads it. */
  video: { name: string; recommended: Voice | null } | null;
  /** The videos where the viewer chose a voice since the page loaded: in the banner, in the dialog
   * of the voices, or with the "Cancel" of a load. Their banner does not show. */
  answered: readonly string[];
  /** The pick of a voice whose files download (`prepare`): its id, the voice that loads, and the
   * setting that it gives when its files are here. */
  picking: { id: number; voice: Voice; picked: Voice | null } | null;
  /** The toast of a voice that did not load: its id, and its text. */
  toast: { id: number; text: string } | null;
  /** The last id of a pick or a toast: the result of an old pick, or the end of an old toast,
   * changes nothing. */
  ids: number;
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
  /** A voice of the dialog: null is "Use recommended". */
  | { type: "voice click"; picked: Voice | null }
  /** Escape, "Close" or the backdrop closed the dialog of the voices. */
  | { type: "dialog closed" }
  /** "Cancel" of the load of a voice. */
  | { type: "cancel click" }
  /** "Use <recommended>" and "Keep <picked>" of the banner. */
  | { type: "use recommended click" }
  | { type: "keep click" }
  // The app.
  /** The kept settings, read one time at the start, and the voices that this page can run. */
  | { type: "kept"; captions: KeptCaptions; narrator: KeptNarrator; runnable: readonly Voice[] }
  /** The build watches the video `name`, whose project recommends `recommended`. */
  | { type: "video"; name: string; recommended: Voice | null }
  /** The files of the pick `id` are here, or did not load. */
  | { type: "prepared"; id: number }
  | { type: "prepare failed"; id: number; message: string }
  /** The time of the toast `id` ended. */
  | { type: "toast expired"; id: number };

/** What can get the focus: the settings button, an item of the menu, or the row of the voice of the
 * setting in the dialog of the voices. */
export type FocusTarget = "settings" | "current voice" | ItemId;

export type Effect =
  /** Keep the state's value of the setting (`writeSetting`). */
  | { kind: "keep"; setting: "captions" | "narrator" }
  /** Move the focus to `target`. */
  | { kind: "focus"; target: FocusTarget }
  /** Set the output volume. */
  | { kind: "volume"; level: number }
  /** Go into full screen, or out of it. */
  | { kind: "fullscreen" }
  /** The player waits for the first sound of `voice` at its place (`Player.expect`); null: it
   * waits no more. */
  | { kind: "expect"; voice: Voice | null }
  /** Download the files of `voice`: the result is the event `prepared` or `prepare failed`. */
  | { kind: "prepare"; id: number; voice: Voice }
  /** Stop the download of a pick, and the indicator of the load of a voice. */
  | { kind: "cancel load" }
  /** The build makes the video again with `choice`, from the place that plays. */
  | { kind: "use voice"; choice: VoiceChoice }
  /** The toast `id` hides after its time. */
  | { kind: "toast timer"; id: number };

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
    dialog: false,
    recommended: "aula-voice",
    video: null,
    answered: [],
    picking: null,
    toast: null,
    ids: 0,
  };
}

/** The kept narrator setting of `state`. */
export const keptNarrator = ({ voices: { picked } }: UiState): KeptNarrator =>
  picked === null ? { _tag: "recommended" } : { _tag: "picked", narrator: picked };

/** The banner of a picked voice that is not the voice that the video recommends (#1038): the two
 * voices, or null when it hides. It shows until the viewer chooses a voice for the video. A
 * recommended voice that this page cannot run gives no banner: the viewer cannot use it here. */
export function banner({ video, answered, voices }: UiState): { recommended: Voice; picked: Voice } | null {
  if (video === null || answered.includes(video.name)) return null;
  const { recommended } = video;
  const { picked, runnable } = voices;
  if (recommended === null || picked === null || picked === recommended || !runnable.includes(recommended)) return null;
  return { recommended, picked };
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
      return {
        state: { ...state, menu: { open: false }, dialog: true },
        effects: [{ kind: "focus", target: "current voice" }],
      };
    case "captions":
      return submenu(state);
    case "back":
      return back(state);
    default:
      return captions(state, PICKS[item](state.captions));
  }
}

/** The viewer chose a voice for the video that plays: its banner hides. */
const answer = (state: UiState): UiState =>
  state.video === null || state.answered.includes(state.video.name)
    ? state
    : { ...state, answered: [...state.answered, state.video.name] };

/** Shows `text` in a new toast. */
const toast = (state: UiState, text: string): Step => {
  const id = state.ids + 1;
  return { state: { ...state, ids: id, toast: { id, text } }, effects: [{ kind: "toast timer", id }] };
};

/** The setting is `picked` now: the browser keeps it, and the build uses it. */
const choose = (state: UiState, picked: Voice | null): Step => {
  const voices = { ...state.voices, picked };
  return {
    state: { ...state, voices, picking: null },
    effects: [
      { kind: "keep", setting: "narrator" },
      { kind: "use voice", choice: voices },
    ],
  };
};

/** The viewer chose `picked` for the video. From the pick to the first sound of the new voice, the
 * player waits once, at its place. The setting changes at once for aula-voice; a Phonon voice first
 * downloads its files (`prepare`), and the setting changes when they are here. A newer pick stops
 * the download of the one before. */
function pick(state: UiState, picked: Voice | null): Step {
  const before: Effect[] = state.picking ? [{ kind: "cancel load" }] : [];
  const voice = effectiveVoice(state.recommended, { ...state.voices, picked });
  before.push({ kind: "expect", voice });
  if (VOICES[voice].family === "aula-voice") {
    const chosen = choose(state, picked);
    return { state: chosen.state, effects: [...before, ...chosen.effects] };
  }
  const id = state.ids + 1;
  return {
    state: { ...state, ids: id, picking: { id, voice, picked } },
    effects: [...before, { kind: "prepare", id, voice }],
  };
}

/** The viewer's "Cancel" of the load of a voice. A pick stops, and the voice that played stays. The
 * load of the voice of the video (its first cue) makes the choice aula-voice: the browser keeps no
 * setting, so a reload is back on "Use recommended". */
function cancel(state: UiState): Step {
  const answered = answer(state);
  if (state.picking)
    return {
      state: { ...answered, picking: null },
      effects: [{ kind: "cancel load" }, { kind: "expect", voice: null }],
    };
  const voices: VoiceChoice = { ...state.voices, picked: "aula-voice" };
  return {
    state: { ...answered, voices },
    effects: [{ kind: "cancel load" }, { kind: "expect", voice: "aula-voice" }, { kind: "use voice", choice: voices }],
  };
}

/** The kept settings. A kept voice that this page cannot run: the setting goes back to its default
 * (its key goes), and a toast says so. */
function kept(state: UiState, event: Extract<UiEvent, { type: "kept" }>): Step {
  const { narrator, runnable } = event;
  const read = { ...state, captions: event.captions, voices: { picked: null, runnable } };
  if (narrator._tag === "recommended") return same(read);
  const picked = runnable.find((voice) => voice === narrator.narrator);
  if (picked !== undefined) return same({ ...read, voices: { picked, runnable } });
  const shown = toast(
    read,
    `The voice ${NARRATORS[narrator.narrator].name} is not available here. The video uses its recommended voice.`,
  );
  return { state: shown.state, effects: [{ kind: "keep", setting: "narrator" }, ...shown.effects] };
}

/** The download of the files of the pick `id` failed: the voice that played stays, and the toast
 * says what failed. The result of an old pick changes nothing. */
function failed(state: UiState, id: number, message: string): Step {
  if (state.picking?.id !== id) return same(state);
  const shown = toast(
    { ...state, picking: null },
    `The voice ${NARRATORS[state.picking.voice].name} did not load: ${message}`,
  );
  return { state: shown.state, effects: [{ kind: "cancel load" }, { kind: "expect", voice: null }, ...shown.effects] };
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
    case "dialog closed":
      return state.dialog
        ? { state: { ...state, dialog: false }, effects: [{ kind: "focus", target: "settings" }] }
        : same(state);
    case "voice click": {
      const picked = pick(answer({ ...state, dialog: false }), event.picked);
      return { state: picked.state, effects: [{ kind: "focus", target: "settings" }, ...picked.effects] };
    }
    case "use recommended click":
      return pick(answer(state), null);
    case "keep click":
      return same(answer(state));
    case "cancel click":
      return cancel(state);
    case "kept":
      return kept(state, event);
    case "video":
      return same({
        ...state,
        recommended: event.recommended ?? state.recommended,
        video: { name: event.name, recommended: event.recommended },
      });
    case "prepared":
      return state.picking?.id === event.id ? choose(state, state.picking.picked) : same(state);
    case "prepare failed":
      return failed(state, event.id, event.message);
    case "toast expired":
      return same(state.toast?.id === event.id ? { ...state, toast: null } : state);
    default:
      // A new event that `reduce` does not handle is a type error here.
      return event satisfies never;
  }
}
