import type { offeredNarrators } from "../host-data.ts";
// The UI state of the player (#1049): what the controls show, with no DOM, no browser and no time.
// `reduce` is the one place that changes it: an event in, the new state and the effects out. The
// render (render.ts) shows a state, and the loop (ui.ts) runs the effects through the edge
// (edge.ts). No field of the state is read back from the DOM.

import {
  catalogLanguage,
  catalogVoice,
  type Mode,
  type NarrationCatalog,
  type NarrationLanguage,
  type Voice,
} from "@beff/aula";
import type { InstrumentName, MusicMix } from "aula-music";
import { effectiveVoice, type VoiceChoice } from "aula-voice";
import type { Pauses, Tuning } from "aula-project";
import { fill, uiStrings } from "../ui-catalog/index.ts";

import type { CaptionColors, CaptionSize } from "aula-engine";
import type { PlayerPage } from "../capabilities.ts";
import type { KeptCaptions } from "../parsers.ts";
import {
  type Choice,
  type Choices,
  MENU_OPTIONS,
  MENU_ROWS,
  type MenuRowId,
  type SettingName,
  SETTINGS_DEFAULTS,
  type SettingValues,
  type Speed,
  SPEED_OPTIONS,
  VIDEO,
  type VideoTheme,
  valueOf,
  videoValues,
  viewer,
} from "../settings.ts";

/** A row of the settings menu that opens a submenu: a setting's, or the Advanced submenu (#1245). */
type Row = Exclude<MenuRowId, "narrator">;

/** A row that opens the submenu of a setting. */
type SettingRow = Exclude<Row, "advanced">;

/** The panels of the settings menu: the main panel, and a submenu for each of its rows. */
export type Panel = "main" | Row;

/** The kind of the last pointer on the player (#1039): a pen is a mouse. */
export type Input = "touch" | "mouse";

/** The tabs of the video under the player (at its side in the wide layout): one panel shows at a
 * time (#1202). The list of videos is not a tab: it is in the playlist box above them (#1260). */
export type ListPanel = "chapters" | "transcript";
export const TABS: readonly ListPanel[] = ["chapters", "transcript"];

/** The keys of the tab list that move the selection (the WAI-ARIA tabs pattern). */
const TAB_KEYS = ["ArrowLeft", "ArrowRight", "Home", "End"] as const;
export type TabKey = (typeof TAB_KEYS)[number];
export const isTabKey = (key: string): key is TabKey => TAB_KEYS.some((known) => known === key);

/** How long the controls show after the last move of a mouse, the last touch or a key. */
export const AWAKE_MS = 3000;

/** How long a toast shows. */

/** The seconds of a jump of the center buttons and of the Left and Right keys. */
export const JUMP = 10;

/** The toast of a full screen whose orientation lock did not occur, and how long it shows. */
export const TURN_MS = 4000;

/** The shortcut keys of the player, as `KeyboardEvent.key` in lower case. */
const SHORTCUTS = [" ", "k", "arrowleft", "arrowright", "f", "m", "c"] as const;
export type Shortcut = (typeof SHORTCUTS)[number];

/** True when `key` (in lower case) is a shortcut key. */
export const isShortcut = (key: string): key is Shortcut => SHORTCUTS.some((known) => known === key);

/** The controls over the picture (#1039). They show while the video does not play; during play
 * they hide `AWAKE_MS` after the last move, touch or key. Times are in milliseconds of the page's
 * clock (`performance.now()`). */
interface Controls {
  /** The kind of the last pointer on the player. */
  input: Input;
  /** The video plays: the controls can hide. */
  playing: boolean;
  /** A move, a touch or a key showed them, and their time is not over. */
  awake: boolean;
  /** The end of their time. */
  until: number;
  /** A timer runs: its end sends `awake end`. One timer runs at a time: a move only moves
   * `until`, so a move of the mouse starts no timer. */
  timer: boolean;
  /** The mouse is over the control bar. */
  over: boolean;
  /** The viewer drags the seek bar. */
  dragging: boolean;
  /** The keyboard focus is in the controls (`:focus-visible`): a Tab to them shows them. */
  focused: boolean;
}

export interface UiState {
  /** The settings menu: closed, or open on a panel. A menu opens on its main panel. `typed` is
   * the text the viewer typed in a number field and has not applied yet (on leaving the field, or
   * with Enter): the field shows it until then. */
  menu: ({ open: false } | { open: true; panel: Panel }) & {
    typed?: { field: FieldId; text: string } | null | undefined;
  };
  /** The choice of each setting of the player (#1158): the video's value, or the viewer's value.
   * The captions are shown or not, with their size; the speed is that of the player (#1151); the
   * narrator is the voice (#934). */
  settings: Choices;
  /** The video's value of each setting, from the theme of the video that the build said last
   * (`videoValues`); the mode's is the browser's mode (`prefers-color-scheme`, #1214). */
  videoValues: SettingValues;
  /** The language of the narration of the current video (#1429), from its theme: the voices
   * dialog shows the voices of this language, and a picked voice of another language does not
   * speak it. */
  language: NarrationLanguage;
  /** The voices of the page (`PageData.voices`): the voices of the site that speak its language.
   * The dialog of the voices lists only these. */
  voices: readonly string[];
  /** The host pick for the current video, if any. */
  hostNarrator: string | null | undefined;
  pre?: ReturnType<typeof offeredNarrators>["pre"] | null | undefined;
  /** The player of the page. */
  page: PlayerPage;
  /** The engine's catalog, from the site list: the names, the groups and the files of the voices.
   * Null before the app reads the site list. */
  catalog: NarrationCatalog | null | undefined;
  /** The sound is muted. */
  muted: boolean;
  /** The value of the volume slider, from 0 to 1. */
  volume: number;
  /** The dialog of the voices shows. */
  dialog: boolean;
  /** The Info dialog shows: the versions of aula and aula-voice, and the commit (#1203). */
  info: boolean;
  /** The player's own context menu (a right-click or a long press on the player), at its point
   * in the player, in CSS pixels; null when it is closed. */
  context: { x: number; y: number } | null | undefined;
  /** The video that the build watches, and the fields of its theme that give the video's value of
   * a setting: null before the build loads it. */
  video: { name: string; theme: VideoTheme | null | undefined } | null | undefined;
  /** The theme of the last video that the build loaded: the page takes its mode and its colours
   * from it (#1157), and keeps them while the next video loads. Null before the first load: the
   * page has the colours of `PAGE_TOKENS` (aula-engine, #1270). */
  look: VideoTheme | null | undefined;
  /** The videos where the viewer chose a voice since the page loaded: in the banner, in the dialog
   * of the voices, or with the "Cancel" of a load. Their banner does not show. */
  answered: readonly string[];
  /** The pick of a voice whose files download (`prepare`): its id, the voice that loads, and the
   * choice that it gives when its files are here. */
  picking: { id: number; voice: string; picked: Choice<string> } | null | undefined;
  /** The toast: its id, and its text. */
  toast: { id: number; text: string } | null | undefined;
  /** The last id of a pick or a toast: the result of an old pick, or the end of an old toast,
   * changes nothing. */
  ids: number;
  /** The controls over the picture. */
  controls: Controls;
  /** The selected tab: its panel is the one that shows. It is not kept: a page starts on
   * Chapters. */
  tab: ListPanel;
  /** The list has more than one video: the series button shows. */
  manyVideos: boolean;
  /** The playlist box is open: its list of videos shows (#1260). It starts open in the wide
   * layout, where the side column has room for it, and closed in the others. It is not kept. */
  playlist: boolean;
  /** The browser has the full screen API: the full screen button shows, and F works. */
  canFullscreen: boolean;
  /** A video is chosen: the center buttons and the shortcut keys work. */
  chosen: boolean;
}

/** An item of the Captions submenu that sets the captions. */
type PickId = "show:on" | "show:off" | `size:${CaptionSize}`;

/** An item of the Caption colours submenu that sets the colours of the captions (#1159). */
type ColorsId = `colors:${CaptionColors}`;

/** An item of the Highlight spoken word submenu that sets the mark of the spoken word in the captions. */
type WordsId = "words:off" | "words:on";

/** An item of the Appearance submenu that sets the mode of the page (#1214). */
type ModeId = `mode:${Mode}`;

/** An item of the Speed submenu that sets the speed. */
type SpeedId = `speed:${Speed}`;

/** The item of a submenu that sets its setting to Auto: "Auto: the video's value" (for the mode,
 * "Auto: the browser's mode"). */
type ResetId = `reset:${SettingRow}`;

/** A number field of the Pauses or the Music submenu (#1115): an input in the markup. */
export type FieldId =
  | "pause:paragraph"
  | "pause:sentence"
  | "mix:level"
  | `mix:${InstrumentName}`
  | "mix:card"
  | "mix:hold"
  | "mix:lead"
  | "mix:delay"
  | "mix:release";

/** The stable id of an item of the settings menu: its `data-item` in the markup. */
export type ItemId =
  | "narrator"
  | "info"
  | Row
  | `back:${Row}`
  | ResetId
  | PickId
  | ColorsId
  | WordsId
  | SpeedId
  | FieldId
  | ModeId;

/** True when `id` is a row of the menu. */
const isMenuRow = (id: string): id is MenuRowId => id in MENU_ROWS;

/** The rows of the panel `panel`, in the order of the menu. */
const rowsIn = (panel: "main" | "advanced"): MenuRowId[] =>
  Object.keys(MENU_ROWS)
    .filter(isMenuRow)
    .filter((row) => MENU_ROWS[row].panel === panel);

/** The items of the submenu of the row `row`: the options of its groups, in order. */
const optionItems = (row: keyof typeof MENU_OPTIONS): ItemId[] =>
  MENU_OPTIONS[row].flatMap((group) => group.options.map((option) => option.id));

/** The items of each panel, in the order of the menu. The main panel has the rows that a viewer
 * uses; the Advanced submenu has the others (#1245). Info is last. */
const PANELS: Record<Panel, readonly ItemId[]> = {
  main: [...rowsIn("main"), "info"],
  advanced: ["back:advanced", ...rowsIn("advanced")],
  captions: ["back:captions", "reset:captions", ...optionItems("captions")],
  colors: ["back:colors", "reset:colors", ...optionItems("colors")],
  words: ["back:words", "reset:words", ...optionItems("words")],
  speed: ["back:speed", "reset:speed", ...optionItems("speed")],
  pauses: ["back:pauses", "reset:pauses", "pause:paragraph", "pause:sentence"],
  mix: [
    "back:mix",
    "reset:mix",
    "mix:level",
    "mix:pulse",
    "mix:piano",
    "mix:pad",
    "mix:bass",
    "mix:card",
    "mix:hold",
    "mix:lead",
    "mix:delay",
    "mix:release",
  ],
  mode: ["back:mode", "reset:mode", ...optionItems("mode")],
};

/** A number field: its setting, its lowest value (null: none), and its number in a value of the
 * setting. */
type Field =
  | {
      setting: "pauses";
      min: number | null | undefined;
      get(value: Pauses): number;
      set(value: Pauses, n: number): Pauses;
    }
  | {
      setting: "mix";
      min: number | null | undefined;
      get(value: MusicMix): number;
      set(value: MusicMix, n: number): MusicMix;
    };

/** A field of a pause, in seconds: 0 or more. */
const pause = (key: keyof Pauses): Field => ({
  setting: "pauses",
  min: 0,
  get: (value) => value[key],
  set: (value, n) => ({ ...value, [key]: n }),
});

/** A field of the mix: a time in seconds (0 or more), or decibels. */
const mixField = (
  key: "levelDb" | "cardDuckDb" | "holdSeconds" | "duckLeadSeconds" | "releaseDelaySeconds" | "duckReleaseSeconds",
): Field => ({
  setting: "mix",
  min: key.endsWith("Db") ? null : 0,
  get: (value) => value[key],
  set: (value, n) => ({ ...value, [key]: n }),
});

/** The field of the duck of an instrument, in decibels. */
const duck = (name: InstrumentName): Field => ({
  setting: "mix",
  min: null,
  get: (value) => value.ducksDb[name],
  set: (value, n) => ({ ...value, ducksDb: { ...value.ducksDb, [name]: n } }),
});

/** The number fields of the Pauses and the Music submenus. */
const FIELDS: Record<FieldId, Field> = {
  "pause:paragraph": pause("paragraphPauseSeconds"),
  "pause:sentence": pause("sentencePauseSeconds"),
  "mix:level": mixField("levelDb"),
  "mix:pulse": duck("pulse"),
  "mix:piano": duck("piano"),
  "mix:pad": duck("pad"),
  "mix:bass": duck("bass"),
  "mix:card": mixField("cardDuckDb"),
  "mix:hold": mixField("holdSeconds"),
  "mix:lead": mixField("duckLeadSeconds"),
  "mix:delay": mixField("releaseDelaySeconds"),
  "mix:release": mixField("duckReleaseSeconds"),
};

/** True when `item` is a number field. */
export const isField = (item: ItemId): item is FieldId => item in FIELDS;

/** The number of the field `id` in `state`. */
export function fieldValue(state: UiState, id: FieldId): number {
  const field = FIELDS[id];
  return field.setting === "pauses" ? field.get(setting(state, "pauses")) : field.get(setting(state, "mix"));
}

/** The speed of each item of the Speed submenu. */
const SPEED_PICKS = new Map(SPEED_OPTIONS.map((option) => [option.id, option.value] as const));

/** True when `item` is an item of the Speed submenu. */
const isSpeedId = (item: ItemId): item is SpeedId => SPEED_OPTIONS.some((option) => option.id === item);

/** The captions after a click on each item of the Captions submenu: a pick of a size shows them. */
const PICKS: Record<PickId, (captions: KeptCaptions) => KeptCaptions> = {
  "show:on": ({ size }) => ({ on: true, size }),
  "show:off": ({ size }) => ({ on: false, size }),
  "size:small": () => ({ on: true, size: "small" }),
  "size:medium": () => ({ on: true, size: "medium" }),
  "size:large": () => ({ on: true, size: "large" }),
};

/** True when `item` is an item of the Captions submenu. */
const isPickId = (item: ItemId): item is PickId => item in PICKS;

/** The ids of the items, in the order of the menu. */
export const ITEMS: readonly ItemId[] = [
  ...PANELS.main,
  ...PANELS.advanced,
  ...PANELS.captions,
  ...PANELS.colors,
  ...PANELS.words,
  ...PANELS.speed,
  ...PANELS.pauses,
  ...PANELS.mix,
  ...PANELS.mode,
];

/** True when `id` is the id of an item. */
export const isItem = (id: string): id is ItemId => ITEMS.some((item) => item === id);

/** The keys of the open menu that the state handles. Enter and Space click the item. */
export const MENU_KEYS = ["ArrowDown", "ArrowUp", "Home", "End", "ArrowRight", "ArrowLeft", "Escape", "Tab"] as const;
export type MenuKey = (typeof MENU_KEYS)[number];

export type UiEvent =
  // The viewer. An event carries the DOM facts that the rule needs (`at`: the item with the focus).
  | { type: "settings click" }
  | { type: "settings key"; key: "ArrowDown" | "ArrowUp" }
  | { type: "menu key"; key: MenuKey; at: ItemId | null | undefined }
  | { type: "menu click"; item: ItemId }
  /** The viewer typed `text` in the number field `field`: it applies when they leave the field or
   * press Enter. */
  | { type: "field input"; field: FieldId; text: string }
  /** The number field `field` applies `value`: the viewer typed it and left the field or pressed
   * Enter, or stepped it (its stepper, an arrow key or the wheel). */
  | { type: "field change"; field: FieldId; value: number }
  | { type: "outside click" }
  | { type: "captions click" }
  | { type: "mute click" }
  | { type: "volume"; value: number }
  | { type: "fullscreen click" }
  /** A voice of the dialog: null is "Use initial", the video's value. */
  | { type: "voice click"; picked: string | null | undefined }
  /** Escape, "Close" or the backdrop closed the dialog of the voices. */
  | { type: "dialog closed" }
  /** A right-click or a long press on the player, at the point `x`, `y` of the player. */
  | { type: "context menu"; x: number; y: number }
  /** Escape in the context menu closed it. */
  | { type: "context closed" }
  /** "Info" of the context menu. */
  | { type: "info click" }
  /** Escape, "Close" or the backdrop closed the Info dialog. */
  | { type: "info closed" }
  /** "Cancel" of the load of a voice. */
  | { type: "cancel click" }
  /** The two buttons of the banner: "Use <initial>" and "Keep <picked>" (#1038). */
  | { type: "banner use click" }
  | { type: "banner keep click" }
  /** "Use aula-voice" under the loading indicator, while the player waits for a voice that is too
   * slow on this device (slow-voice.ts). */
  | { type: "slow click" }
  // The app.
  /** The browser's mode (`prefers-color-scheme`), at the start and at each change. */
  | { type: "scheme"; mode: Mode }
  /** The kept settings, read one time at the start. */
  | ({ type: "offer narrators"; narrator: Choice<string> } & ReturnType<typeof offeredNarrators>)
  | { type: "kept"; settings: Choices }
  /** The engine's catalog, from the site list. */
  | { type: "catalog"; catalog: NarrationCatalog }
  /** The build watches the video `name`, with the fields `theme` of its theme (null before the
   * build loads it). */
  | { type: "video"; name: string; theme: VideoTheme | null | undefined }
  /** The files of the pick `id` are here, or did not load. */
  | { type: "prepared"; id: number }
  | { type: "prepare failed"; id: number; message: string }
  /** The time of the toast `id` ended. */
  | { type: "toast expired"; id: number }
  // The controls over the picture (#1039). `at` is the time of the event.
  /** The facts of the browser, at the start: the page has no hover (a phone), and it has the full
   * screen API. */
  | { type: "browser"; touch: boolean; fullscreen: boolean; columns: boolean }
  /** A video is chosen. */
  | { type: "chosen" }
  /** The video plays, or not (it is paused, it waits, it ended, it failed). */
  | { type: "playing"; playing: boolean }
  /** A pointer went down on the player: `control` when it is on a control. */
  | { type: "pointer down"; input: Input; control: boolean; at: number }
  /** The mouse moved over the player, or left it. */
  | { type: "mouse move"; at: number }
  | { type: "mouse leave" }
  /** The mouse is over the control bar, or not. */
  | { type: "bar hover"; over: boolean }
  /** A click or a tap on the picture. */
  | { type: "stage click"; at: number }
  /** A drag of the seek bar starts or ends. */
  | { type: "drag"; on: boolean }
  /** The keyboard focus came into the controls (`visible`: it is `:focus-visible`), or left them. */
  | { type: "focus"; visible: boolean }
  /** The time of the controls ended. */
  | { type: "awake end"; at: number }
  /** The center play button, and the center buttons that jump. */
  | { type: "center play click" }
  | { type: "jump click"; seconds: number }
  /** A shortcut key, when the focus is not in a control, the menu or a dialog. */
  | { type: "shortcut"; key: Shortcut; at: number }
  /** A click on a tab. */
  | { type: "tab click"; tab: ListPanel }
  /** A key of the tab list on the tab `at`. */
  | { type: "tab key"; key: TabKey; at: ListPanel }
  /** The list of videos has more than one video, or not. */
  | { type: "videos"; many: boolean }
  /** A click on the header of the playlist box. */
  | { type: "playlist click" }
  /** Full screen started, but the screen did not turn to landscape. */
  | { type: "lock failed" };

/** What can get the focus: the settings button, an item of the menu, or the row of the voice of the
 * setting in the dialog of the voices. */
export type FocusTarget =
  | "settings"
  | "current voice"
  | "context"
  | "playlist"
  | "current video"
  | `tab:${ListPanel}`
  | ItemId;

export type UiEffect =
  /** Keep the state's choice of the setting (`writeSetting`). */
  | { kind: "keep"; setting: SettingName }
  /** The player plays at the state's speed. */
  | { kind: "speed" }
  /** The build makes the video again with the state's pauses and mix (`tuning`). */
  | { kind: "tune" }
  /** Move the focus to `target`. */
  | { kind: "focus"; target: FocusTarget }
  /** Set the output volume. */
  | { kind: "volume"; level: number }
  /** Go into full screen, or out of it. */
  | { kind: "fullscreen" }
  /** The player waits for the first sound of `voice` at its place (`Player.expect`); null: it
   * waits no more. */
  | { kind: "expect"; voice: string | null | undefined }
  /** Download the files of `voice`: the result is the event `prepared` or `prepare failed`. */
  | { kind: "prepare"; id: number; voice: string }
  /** Stop the download of a pick, and the indicator of the load of a voice. */
  | { kind: "cancel load" }
  /** The build makes the video again with `choice`, from the place that plays. */
  | { kind: "use voice"; choice: VoiceChoice }
  /** The load of a voice failed: the app stops, and the error screen shows `message` (#1315). */
  | { kind: "crash"; message: string }
  /** The toast `id` hides after `ms`. */
  | { kind: "toast timer"; id: number; ms: number }
  /** The player plays or pauses. */
  | { kind: "toggle" }
  /** The player jumps `seconds` from its position, inside the video. */
  | { kind: "jump"; seconds: number }
  /** The time of the controls ends after `ms`: the event `awake end`. */
  | { kind: "awake timer"; ms: number }
  /** The focus leaves the controls. */
  | { kind: "blur" };

/** The result of an event: the new state, and the effects to do. */
export interface Step {
  state: UiState;
  effects: readonly UiEffect[];
}

/** The state before the app reads the kept settings: each setting at the video's value, which is
 * its default, the menu closed, the sound on at full volume, and no voice to pick. */
export function start(
  language: NarrationLanguage,
  voices: readonly string[],
  page: PlayerPage,
  catalog: NarrationCatalog | null | undefined,
  hostNarrator: string | null | undefined,
): UiState {
  return {
    menu: { open: false },
    settings: {
      narrator: VIDEO,
      captions: VIDEO,
      captionColors: VIDEO,
      captionWords: VIDEO,
      speed: VIDEO,
      pauses: VIDEO,
      mix: VIDEO,
      mode: VIDEO,
    },
    videoValues: videoValues(null, SETTINGS_DEFAULTS.mode, catalog, hostNarrator, language),
    language,
    voices,
    hostNarrator,
    page,
    catalog,
    muted: false,
    volume: 1,
    dialog: false,
    info: false,
    context: null,
    video: null,
    look: null,
    answered: [],
    picking: null,
    toast: null,
    ids: 0,
    controls: {
      input: "mouse",
      playing: false,
      awake: false,
      until: 0,
      timer: false,
      over: false,
      dragging: false,
      focused: false,
    },
    tab: "chapters",
    manyVideos: true,
    playlist: false,
    canFullscreen: false,
    chosen: false,
  };
}

/** True when the controls show: while the video does not play, while the menu, a dialog or the
 * context menu is open, during a drag of the seek bar, while the mouse is over the bar or the keyboard focus is in
 * the controls, and in their time after a move, a touch or a key. */
export function controlsShown({ controls, menu, dialog, info, context }: UiState): boolean {
  return (
    !controls.playing ||
    menu.open ||
    dialog ||
    info ||
    context != null ||
    controls.dragging ||
    controls.over ||
    controls.focused ||
    controls.awake
  );
}

/** The value of the setting `name` in `state`: the viewer's value, else the video's value. */
export const setting = <K extends SettingName>(state: UiState, name: K): SettingValues[K] =>
  valueOf(state.settings[name], state.videoValues[name]);

/** The mode that a video forces (#1214), or null: the viewer chooses. */
const forcedMode = (state: UiState): Mode | null | undefined => {
  const mode = state.look?.mode ?? "viewer";
  return mode === "viewer" ? null : mode;
};

/** The mode of the page (#1214): the mode that the video forces, else the mode setting (Auto: the
 * browser's mode). */
export const pageMode = (state: UiState): Mode => forcedMode(state) ?? setting(state, "mode");

/** The colours of the page from the theme of the video (#1157): the accent of the page in its mode
 * (`theme.page.accent`) and the colour of the player box (`theme.picture.background`). Null before
 * the build loads a video: the page keeps the colours of `PAGE_TOKENS` (aula-engine). */
export const pageColors = (state: UiState): { accent: string; stage: string } | null | undefined =>
  state.look == null ? null : { accent: state.look.page.accent[pageMode(state)], stage: state.look.background };

/** The player's setting of the voice for the build, with the narrator `narrator` on a page whose
 * host narrated with `hostNarrator`: the video's value is "Use initial", which is
 * `hostNarrator`, or null (the initial narrator) when the host narrated none. */
export const choiceOf = (narrator: Choice<string>, hostNarrator: string | null | undefined): VoiceChoice => ({
  picked: narrator._tag === "video" ? hostNarrator : narrator.value,
});

/** The player's setting of the voice in `state`, as the build takes it. */
export const voiceChoice = (state: UiState): VoiceChoice => ({
  ...choiceOf(state.settings.narrator, state.hostNarrator),
  ...(state.pre == null ? {} : { preNarrators: state.pre.map((row) => row.id) }),
});

/** The player's pauses and mix in `state`, as the build takes them (#1115): the video's pauses
 * are null, so the build uses the pauses of the theme of each video. */
export const tuning = (state: UiState): Tuning => {
  const { pauses } = state.settings;
  return { pauses: pauses._tag === "video" ? null : pauses.value, mix: setting(state, "mix") };
};

/** The banner of a picked voice that is not the initial voice (#1038, `videoValues`): the
 * two voices, or null when it hides. It shows on the player full only, until the viewer chooses a
 * voice for the video, and only when the initial voice is a voice of the page. */
export function banner({
  video,
  answered,
  settings,
  voices,
  page,
  videoValues: values,
}: UiState): { initial: string; picked: string } | null | undefined {
  if (page === "lite" || video == null || video.theme == null || answered.includes(video.name)) return null;
  const initial = values.narrator;
  const { narrator } = settings;
  if (narrator._tag === "video" || narrator.value === initial || !voices.includes(initial)) return null;
  return { initial, picked: narrator.value };
}

/** True when the row `item` of the menu shows: the Narrator row on the player full when the dialog
 * of the voices has a choice (two voices of the page, or the video's voice is one), the Appearance
 * row when the video does not force a mode. */
export function rowShown(state: UiState, item: ItemId): boolean {
  if (item === "narrator") return state.voices.length > 0;
  return item !== "mode" || forcedMode(state) == null;
}

/** The items of the menu panel that shows, in order; none while the menu is closed. */
export function items(state: UiState): readonly ItemId[] {
  if (!state.menu.open) return [];
  return PANELS[state.menu.panel].filter((item) => rowShown(state, item));
}

/** The output level of `state`: 0 when muted. */
export const level = (state: UiState): number => (state.muted ? 0 : state.volume);

/** The captions of `state` shown or hidden: the captions button, C, and "Show" of the menu. */
const toggled = (state: UiState): KeptCaptions => {
  const { on, size } = setting(state, "captions");
  return { on: !on, size };
};

/** No change. */
const same = (state: UiState): Step => ({ state, effects: [] });

/** `state` with the choice `choice` of the setting `name`. */
const withChoice = <K extends SettingName>(state: UiState, name: K, choice: Choices[K]): UiState => ({
  ...state,
  settings: { ...state.settings, [name]: choice },
});

/** The settings that a submenu changes. */
type Changed = "captions" | "captionColors" | "captionWords" | "speed" | "pauses" | "mix" | "mode";

/** The effect of a change of each setting of a submenu, after it is kept: the player plays at a new
 * speed, and the build makes the video again with new pauses or a new mix. */
const AFTER: Record<Changed, readonly UiEffect[]> = {
  captions: [],
  captionColors: [],
  captionWords: [],
  speed: [{ kind: "speed" }],
  pauses: [{ kind: "tune" }],
  mix: [{ kind: "tune" }],
  mode: [],
};

/** The setting of a submenu after the viewer changes it (a pick: the viewer's value; the reset: the
 * video's value): the new state, and keep it. */
const change = <K extends Changed>(state: UiState, name: K, choice: Choices[K]): Step => ({
  state: withChoice(state, name, choice),
  effects: [{ kind: "keep", setting: name }, ...AFTER[name]],
});

/** The viewer set the field `id` to `value`: the viewer's value of its setting. A value that is not
 * a number, or that is under the lowest value of the field, changes nothing. */
function fieldChange(state: UiState, id: FieldId, value: number): Step {
  const field = FIELDS[id];
  if (!Number.isFinite(value) || (field.min != null && value < field.min)) return same(state);
  return field.setting === "pauses"
    ? change(state, "pauses", viewer(field.set(setting(state, "pauses"), value)))
    : change(state, "mix", viewer(field.set(setting(state, "mix"), value)));
}

/** The captions after the viewer sets them to `value`. */
const captions = (state: UiState, value: KeptCaptions): Step => change(state, "captions", viewer(value));

/** The sound after the viewer changes it: the new state, and its output level. */
const sound = (state: UiState): Step => ({ state, effects: [{ kind: "volume", level: level(state) }] });

/** The menu closed. A typed text stays: the field applies it when it loses the focus. */
const closedMenu = (state: UiState): UiState["menu"] => ({ open: false, typed: state.menu.typed });

/** The menu open on `panel`, with the focus on the item that `to` picks from its items. */
const show = (state: UiState, panel: Panel, to: (shown: readonly ItemId[]) => ItemId | undefined | null): Step => {
  const next: UiState = { ...state, menu: { open: true, panel, typed: state.menu.typed } };
  const target = to(items(next));
  return { state: next, effects: target == null ? [] : [{ kind: "focus", target }] };
};

/** The menu closed; `focus` gives the focus back to the settings button. The next open shows the
 * main panel. */
const close = (state: UiState, focus: boolean): Step => ({
  state: { ...state, menu: closedMenu(state) },
  effects: focus ? [{ kind: "focus", target: "settings" }] : [],
});

/** The first and the last item. */
const first = (shown: readonly ItemId[]): ItemId | undefined | null => shown[0];
const last = (shown: readonly ItemId[]): ItemId | undefined | null => shown.at(-1);

/** The item of each submenu that gets the focus when it opens: its checked item (of "Show" for the
 * captions), its first field, or the first row after Back (Advanced). */
const FOCUS: Record<Row, (state: UiState) => ItemId> = {
  captions: (state) => (setting(state, "captions").on ? "show:on" : "show:off"),
  colors: (state) => `colors:${setting(state, "captionColors")}`,
  words: (state) => (setting(state, "captionWords") ? "words:on" : "words:off"),
  speed: (state) => `speed:${setting(state, "speed")}`,
  pauses: () => "pause:paragraph",
  mix: () => "mix:level",
  mode: (state) => `mode:${setting(state, "mode")}`,
  advanced: () => "words",
};

/** The submenu of the row `row`, with the focus on its item of `FOCUS`. */
const submenu = (state: UiState, row: Row): Step => show(state, row, () => FOCUS[row](state));

/** The panel of the row of each submenu: Back and Left go to it. */
const PARENT: Record<Row, Panel> = {
  captions: "main",
  speed: "main",
  advanced: "main",
  words: "advanced",
  colors: "advanced",
  pauses: "advanced",
  mix: "advanced",
  mode: "advanced",
};

/** True when `item` is a row with a submenu. */
const isRow = (item: ItemId | null | undefined): item is Row => item != null && item in PARENT;

/** The panel of the row of the submenu `row`, with the focus on that row. */
const back = (state: UiState, row: Row): Step => show(state, PARENT[row], () => row);

/** The menu button rules of WAI-ARIA (APG) for a key in the open menu: Up, Down, Home and End move
 * the focus, and Up and Down wrap; Right on a row with a submenu opens it; Left goes back to
 * the panel of the submenu's row; Escape closes the menu and gives the focus back to the settings button; Tab
 * closes it. `at` is the item with the focus. */
function menuKey(state: UiState, key: MenuKey, at: ItemId | null | undefined): Step {
  if (!state.menu.open) return same(state);
  const { panel } = state.menu;
  const index = at == null ? -1 : items(state).indexOf(at);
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
      return isRow(at) ? submenu(state, at) : same(state);
    case "ArrowLeft":
      return panel === "main" ? same(state) : back(state, panel);
    case "Escape":
      return close(state, true);
    case "Tab":
      return close(state, false);
    default:
      return key satisfies never;
  }
}

/** A click on the item `item` of the menu: the Narrator row opens the dialog of the voices and the
 * Info row the Info dialog (the menu closes), the other rows open their submenus, "Back" goes back to the panel of its row, the
 * "Auto: …" item sets the setting of its submenu to the video's value, and the other items of a
 * submenu set the captions or the speed. A click in a number field changes nothing: its change
 * does (`field change`). */
function menuClick(state: UiState, item: ItemId): Step {
  if (isField(item)) return same(state);
  const speed = isSpeedId(item) ? SPEED_PICKS.get(item) : undefined;
  if (speed != null) return change(state, "speed", viewer(speed));
  switch (item) {
    case "narrator":
      return {
        state: { ...state, menu: closedMenu(state), dialog: true },
        effects: [{ kind: "focus", target: "current voice" }],
      };
    case "info":
      return same({ ...state, menu: closedMenu(state), info: true });
    case "captions":
    case "colors":
    case "words":
    case "speed":
    case "pauses":
    case "mix":
    case "mode":
    case "advanced":
      return submenu(state, item);
    case "back:captions":
      return back(state, "captions");
    case "back:colors":
      return back(state, "colors");
    case "back:words":
      return back(state, "words");
    case "back:speed":
      return back(state, "speed");
    case "back:pauses":
      return back(state, "pauses");
    case "back:mix":
      return back(state, "mix");
    case "back:mode":
      return back(state, "mode");
    case "back:advanced":
      return back(state, "advanced");
    case "reset:captions":
      return change(state, "captions", VIDEO);
    case "reset:colors":
      return change(state, "captionColors", VIDEO);
    case "colors:white-on-dark":
    case "colors:yellow-on-dark":
      return change(
        state,
        "captionColors",
        viewer(item === "colors:yellow-on-dark" ? "yellow-on-dark" : "white-on-dark"),
      );
    case "reset:words":
      return change(state, "captionWords", VIDEO);
    case "words:off":
    case "words:on":
      return change(state, "captionWords", viewer(item === "words:on"));
    case "reset:speed":
      return change(state, "speed", VIDEO);
    case "reset:pauses":
      return change(state, "pauses", VIDEO);
    case "reset:mix":
      return change(state, "mix", VIDEO);
    case "reset:mode":
      return change(state, "mode", VIDEO);
    case "mode:light":
    case "mode:dark":
      return change(state, "mode", viewer(item === "mode:dark" ? "dark" : "light"));
    default:
      return isPickId(item) ? captions(state, PICKS[item](setting(state, "captions"))) : same(state);
  }
}

/** The viewer chose a voice for the video that plays: its banner hides. */
const answer = (state: UiState): UiState =>
  state.video == null || state.answered.includes(state.video.name)
    ? state
    : { ...state, answered: [...state.answered, state.video.name] };

/** Shows `text` in a new toast for `ms`. */
const toast = (state: UiState, text: string, ms: number): Step => {
  const id = state.ids + 1;
  return { state: { ...state, ids: id, toast: { id, text } }, effects: [{ kind: "toast timer", id, ms }] };
};

/** The controls of `state` with `changes`. */
const withControls = (state: UiState, changes: Partial<Controls>): UiState => ({
  ...state,
  controls: { ...state.controls, ...changes },
});

/** The controls show for `AWAKE_MS` from `at`. A timer starts only when none runs: a later move
 * moves the end of their time, and the timer that runs looks at it when it ends. */
const wake = (state: UiState, at: number): Step => {
  const next = withControls(state, { awake: true, until: at + AWAKE_MS, timer: true });
  return { state: next, effects: state.controls.timer ? [] : [{ kind: "awake timer", ms: AWAKE_MS }] };
};

/** The controls hide at once (when nothing else shows them). The timer that runs ends with no
 * change. */
const sleep = (state: UiState): UiState => withControls(state, { awake: false, until: 0 });

/** The end of the timer at `at`: the controls hide when their time is over; else a timer runs to
 * the end of their time. */
function awakeEnd(state: UiState, at: number): Step {
  const { until } = state.controls;
  if (at < until) return { state, effects: [{ kind: "awake timer", ms: until - at }] };
  return same(withControls(state, { awake: false, timer: false }));
}

/** A click or a tap on the picture. With a mouse it plays or pauses. A finger has no hover: a tap
 * shows the controls when they are hidden, and hides them when they show (the focus leaves them
 * too); it never plays or pauses. */
function stageClick(state: UiState, at: number): Step {
  if (state.controls.input === "mouse") return { state, effects: [{ kind: "toggle" }] };
  if (!controlsShown(state)) return wake(state, at);
  return { state: withControls(sleep(state), { focused: false }), effects: [{ kind: "blur" }] };
}

/** The action of a shortcut key: Space or K plays or pauses, Left and Right jump, F is full
 * screen, M is mute and C is captions. Each key shows the controls for `AWAKE_MS`. */
function shortcut(state: UiState, key: Shortcut, at: number): Step {
  if (!state.chosen) return same(state);
  /** The step the key acts, before the controls wake. */
  function actedStep(): Step {
    switch (key) {
      case " ":
      case "k":
        return { state, effects: [{ kind: "toggle" }] };
      case "arrowleft":
        return { state, effects: [{ kind: "jump", seconds: -JUMP }] };
      case "arrowright":
        return { state, effects: [{ kind: "jump", seconds: JUMP }] };
      case "f":
        return state.canFullscreen ? { state, effects: [{ kind: "fullscreen" }] } : same(state);
      case "m":
        return sound({ ...state, muted: !state.muted });
      case "c":
        return captions(state, toggled(state));
      default:
        return key satisfies never;
    }
  }
  const acted = actedStep();
  const woken = wake(acted.state, at);
  return { state: woken.state, effects: [...acted.effects, ...woken.effects] };
}

/** A key on the tab `at`, with automatic activation: Left and Right select the tab before and
 * after it, and wrap; Home and End the first and the last tab. The focus goes to the selected tab. */
function tabKey(state: UiState, key: TabKey, at: ListPanel): Step {
  const shown = TABS;
  const index = shown.indexOf(at);
  /** The index of the tab `key` selects. */
  function selectedIndex(): number {
    switch (key) {
      case "ArrowLeft":
        return (index - 1 + shown.length) % shown.length;
      case "ArrowRight":
        return (index + 1) % shown.length;
      case "Home":
        return 0;
      case "End":
        return shown.length - 1;
      default:
        return key satisfies never;
    }
  }
  const to = selectedIndex();
  const tab = shown[to] ?? "chapters";
  return { state: { ...state, tab }, effects: [{ kind: "focus", target: `tab:${tab}` }] };
}

/** The events of the controls over the picture. */
function controlsEvent(state: UiState, event: Extract<UiEvent, { type: ControlsEventType }>): Step {
  switch (event.type) {
    case "browser":
      return same({
        ...withControls(state, { input: event.touch ? "touch" : "mouse" }),
        canFullscreen: event.fullscreen,
        playlist: event.columns && state.manyVideos,
      });
    case "chosen":
      return same({ ...state, chosen: true });
    case "playing":
      return same(withControls(state, { playing: event.playing }));
    case "pointer down": {
      const pointed = withControls(state, { input: event.input });
      // A touch on a control keeps the controls for their time.
      return event.input === "touch" && event.control ? wake(pointed, event.at) : same(pointed);
    }
    case "mouse move":
      return wake(withControls(state, { input: "mouse" }), event.at);
    case "mouse leave":
      return same(withControls(sleep(state), { over: false }));
    case "bar hover":
      return same(withControls(state, { over: event.over }));
    case "stage click":
      return stageClick(state, event.at);
    case "drag":
      return same(withControls(state, { dragging: event.on }));
    case "focus":
      return same(withControls(state, { focused: event.visible }));
    case "awake end":
      return awakeEnd(state, event.at);
    case "center play click":
      return { state, effects: [{ kind: "toggle" }] };
    case "jump click":
      return { state, effects: [{ kind: "jump", seconds: event.seconds }] };
    case "shortcut":
      return shortcut(state, event.key, event.at);
    case "tab click":
      return same({ ...state, tab: event.tab });
    case "playlist click": {
      // The focus goes to the current video when the list opens, and back to the header when it
      // closes.
      const playlist = !state.playlist;
      return {
        state: { ...state, playlist },
        effects: [{ kind: "focus", target: playlist ? "current video" : "playlist" }],
      };
    }
    case "tab key":
      return tabKey(state, event.key, event.at);
    case "videos":
      return same({
        ...state,
        manyVideos: event.many,
        playlist: event.many && state.playlist,
      });
    case "lock failed":
      return toast(state, uiStrings(state.language).toast.turnDevice, TURN_MS);
    default:
      return event satisfies never;
  }
}

/** The types of the events of the controls over the picture. */
type ControlsEventType =
  | "browser"
  | "chosen"
  | "playing"
  | "pointer down"
  | "mouse move"
  | "mouse leave"
  | "bar hover"
  | "stage click"
  | "drag"
  | "focus"
  | "awake end"
  | "center play click"
  | "jump click"
  | "shortcut"
  | "tab click"
  | "tab key"
  | "videos"
  | "playlist click"
  | "lock failed";

/** The voice `id` of the catalog of `state`. The app reads the catalog with the list of the videos,
 * before a video plays or the viewer picks a voice. */
function voiceOf(state: UiState, id: string): Voice {
  if (state.catalog == null) throw new Error(`the page has no catalog of the voices: no voice ${id}`);
  return catalogVoice(state.catalog, id);
}

/** The default voice of the language of `state`: the voice that a cancel or the slow-voice
 * button picks. The catalog comes with the list of the videos. */
export function defaultVoice(state: UiState): string {
  if (state.catalog == null) throw new Error("the page has no catalog of the voices");
  return catalogLanguage(state.catalog, state.language).defaultVoice;
}

/** The name of the voice `id` (`voiceOf`). */
export const voiceName = (state: UiState, id: string): string =>
  state.pre?.find((row) => row.id === id)?.name ?? (id.startsWith("cloud-") ? id : voiceOf(state, id).name);

/** The setting is `picked` now: the browser keeps it, and the build uses it. */
const choose = (state: UiState, picked: Choice<string>): Step => {
  const next = { ...withChoice(state, "narrator", picked), picking: null };
  return {
    state: next,
    effects: [
      { kind: "keep", setting: "narrator" },
      { kind: "use voice", choice: voiceChoice(next) },
    ],
  };
};

/** The viewer chose `picked` for the video. From the pick to the first sound of the new voice, the
 * player waits once, at its place. The setting changes at once for aula-voice and a cloud voice; a Phonon voice first
 * downloads its files (`prepare`), and the setting changes when they are here. A newer pick stops
 * the download of the one before. */
function pick(state: UiState, picked: Choice<string>): Step {
  const before: UiEffect[] = state.picking ? [{ kind: "cancel load" }] : [];
  const voice = effectiveVoice(state.videoValues.narrator, choiceOf(picked, state.hostNarrator));
  before.push({ kind: "expect", voice });
  if (
    voice.startsWith("cloud-") ||
    state.pre?.some((row) => row.id === voice) === true ||
    voiceOf(state, voice).provider !== "phonon"
  ) {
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
 * setting, so a reload is back on "Use initial". */
function cancel(state: UiState): Step {
  const answered = answer(state);
  if (state.picking)
    return {
      state: { ...answered, picking: null },
      effects: [{ kind: "cancel load" }, { kind: "expect", voice: null }],
    };
  const voice = defaultVoice(state);
  const next = withChoice(answered, "narrator", viewer(voice));
  return {
    state: next,
    effects: [{ kind: "cancel load" }, { kind: "expect", voice }, { kind: "use voice", choice: voiceChoice(next) }],
  };
}

/** The kept settings, as they are. A kept voice is never deleted because of a load failure
 * (#1315): its key stays, and the voice it names is the voice of the next build. */
function kept(state: UiState, event: Extract<UiEvent, { type: "kept" }>): Step {
  return same({ ...state, settings: event.settings });
}

/** The download of the files of the pick `id` failed: the app stops, and the error screen shows
 * what failed, as a worker crash does (#1315). It does not keep the voice that played. The result
 * of an old pick changes nothing. ("Cancel" of a load is the viewer's choice, and stays.) */
function failed(state: UiState, id: number, message: string): Step {
  if (state.picking?.id !== id) return same(state);
  return {
    state: { ...state, picking: null },
    effects: [
      { kind: "cancel load" },
      { kind: "expect", voice: null },
      {
        kind: "crash",
        message: fill(uiStrings(state.language).toast.voiceDidNotLoad, {
          name: voiceName(state, state.picking.voice),
          message,
        }),
      },
    ],
  };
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
    case "field input":
      return same({ ...state, menu: { ...state.menu, typed: { field: event.field, text: event.text } } });
    case "field change":
      return fieldChange({ ...state, menu: { ...state.menu, typed: undefined } }, event.field, event.value);
    case "outside click":
      if (state.context != null) return same({ ...state, context: null });
      return state.menu.open ? close(state, false) : same(state);
    case "captions click":
      return captions(state, toggled(state));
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
    case "context menu":
      return {
        state: { ...state, menu: closedMenu(state), context: { x: event.x, y: event.y } },
        effects: [{ kind: "focus", target: "context" }],
      };
    case "context closed":
      return state.context == null
        ? same(state)
        : { state: { ...state, context: null }, effects: [{ kind: "focus", target: "settings" }] };
    case "info click":
      return same({ ...state, context: null, info: true });
    case "info closed":
      return state.info
        ? { state: { ...state, info: false }, effects: [{ kind: "focus", target: "settings" }] }
        : same(state);
    case "voice click": {
      const picked = pick(answer({ ...state, dialog: false }), event.picked == null ? VIDEO : viewer(event.picked));
      return { state: picked.state, effects: [{ kind: "focus", target: "settings" }, ...picked.effects] };
    }
    case "banner use click":
      return pick(answer(state), VIDEO);
    case "banner keep click":
      return same(answer(state));
    case "slow click":
      // The pick of aula-voice in the dialog: the setting is kept, and the build speaks again from
      // the place that plays.
      return pick(answer(state), viewer(defaultVoice(state)));
    case "cancel click":
      return cancel(state);
    case "offer narrators":
      return same({
        ...state,
        pre: event.pre,
        voices: event.voices,
        hostNarrator: event.initial,
        settings: { ...state.settings, narrator: event.narrator },
        videoValues: { ...state.videoValues, narrator: event.initial },
      });
    case "kept":
      return kept(state, event);
    case "catalog":
      return same({
        ...state,
        catalog: event.catalog,
        videoValues: {
          ...state.videoValues,
          narrator:
            state.video?.theme == null
              ? (state.hostNarrator ?? catalogLanguage(event.catalog, state.language).defaultVoice)
              : state.videoValues.narrator,
          mix: event.catalog.mix,
        },
      });
    case "scheme":
      return same({ ...state, videoValues: { ...state.videoValues, mode: event.mode } });
    case "video": {
      // A video that the build has not loaded keeps the video's values of the last one.
      const language = event.theme?.language ?? state.language;
      const initial = event.theme?.narrator;
      const unavailable =
        state.page === "full" &&
        state.settings.narrator._tag === "video" &&
        state.hostNarrator == null &&
        initial?.startsWith("cloud-") === true;
      return same({
        ...state,
        dialog: state.dialog || unavailable,
        language,
        videoValues:
          event.theme == null
            ? state.videoValues
            : videoValues(event.theme, state.videoValues.mode, state.catalog, state.hostNarrator, language),
        video: { name: event.name, theme: event.theme },
        look: event.theme ?? state.look,
      });
    }
    case "prepared":
      return state.picking?.id === event.id ? choose(state, state.picking.picked) : same(state);
    case "prepare failed":
      return failed(state, event.id, event.message);
    case "toast expired":
      return same(state.toast?.id === event.id ? { ...state, toast: null } : state);
    case "browser":
    case "chosen":
    case "playing":
    case "pointer down":
    case "mouse move":
    case "mouse leave":
    case "bar hover":
    case "stage click":
    case "drag":
    case "focus":
    case "awake end":
    case "center play click":
    case "jump click":
    case "shortcut":
    case "tab click":
    case "tab key":
    case "videos":
    case "playlist click":
    case "lock failed":
      return controlsEvent(state, event);
    default:
      // A new event that `reduce` does not handle is a type error here.
      return event satisfies never;
  }
}
