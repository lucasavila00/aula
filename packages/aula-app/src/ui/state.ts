// The UI state of the player (#1049): what the controls show, with no DOM, no browser and no time.
// `reduce` is the one place that changes it: an event in, the new state and the effects out. The
// render (render.ts) shows a state, and the loop (ui.ts) runs the effects through the edge
// (edge.ts). No field of the state is read back from the DOM.

import { NARRATORS, type Voice } from "@beff/aula-core";
import { VOICES } from "@beff/aula-narration";
import { effectiveVoice, type VoiceChoice } from "@beff/aula-project";

import type { CaptionSize, KeptCaptions } from "../parsers.ts";
import { type KeptNarrator, SETTINGS } from "../settings.ts";

export interface UiState {
  /** The captions: shown or not, and their size. */
  captions: KeptCaptions;
  /** The dialog of the voices shows. */
  dialog: boolean;
  /** The player's setting of the voice (#934): the picked voice (null: "Use recommended"), and the
   * voices that this page can run. */
  voices: VoiceChoice;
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
  /** The Narrator row of the menu: it opens the dialog of the voices. */
  | { type: "narrator click" }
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

export type Effect =
  /** Keep the state's value of the setting (`writeSetting`). */
  | { kind: "keep"; setting: "captions" | "narrator" }
  /** Move the focus: to the settings button, or to the voice of the setting in the dialog. */
  | { kind: "focus"; target: "settings" | "current voice" }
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

/** The state before the app reads the kept settings: each setting at its default. */
export function start(): UiState {
  return {
    captions: SETTINGS.captions.default,
    dialog: false,
    voices: { picked: null, runnable: [] },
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

interface Step {
  state: UiState;
  effects: readonly Effect[];
}

/** No change. */
const same = (state: UiState): Step => ({ state, effects: [] });

/** The captions after the viewer changes them: the new state, and keep it. */
const captions = (state: UiState, value: KeptCaptions): Step => ({
  state: { ...state, captions: value },
  effects: [{ kind: "keep", setting: "captions" }],
});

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
 * setting. */
export function reduce(state: UiState, event: UiEvent): Step {
  switch (event.type) {
    case "captions click":
      return captions(state, { ...state.captions, on: !state.captions.on });
    case "menu click":
      return captions(state, PICKS[event.item](state.captions));
    case "narrator click":
      return { state: { ...state, dialog: true }, effects: [{ kind: "focus", target: "current voice" }] };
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
