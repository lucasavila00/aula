// The UI state of the player (#1049): what the controls show, with no DOM, no browser and no time.
// `reduce` is the one place that changes it: an event in, the new state and the effects out. The
// render (render.ts) shows a state, and the loop (ui.ts) runs the effects through the edge
// (edge.ts). No field of the state is read back from the DOM.

import { uiStrings } from "../ui-catalog/index.ts";

import type { BedMix, CaptionColors, CaptionSize, NarrationLanguage } from "aula-engine";
import type { PageMode, PlayerVoice } from "aula-contract";
import type { PlayerPage } from "../capabilities.ts";
import type { Offered } from "../page-start.ts";
import type { KeptCaptions } from "../parsers.ts";
import {
  type Choice,
  type Choices,
  MENU_OPTIONS,
  MENU_ROWS,
  type MenuRowId,
  type Resolution,
  RESOLUTION_OPTIONS,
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
 * time (#1202). */
export type ListPanel = "chapters" | "transcript";
export const TABS: readonly ListPanel[] = ["chapters", "transcript"];

/** How long the controls show after the last move of a mouse, the last touch or a key. */
export const AWAKE_MS = 3000;

/** The seconds of a jump of the center buttons and of the Left and Right keys. */
export const JUMP = 10;

/** The seconds of the countdown to the next video. */
export const COUNTDOWN = 10;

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
  /** The video's value of each setting, from the theme of the video whose times came last
   * (`videoValues`); the mode's is the mode of the browser or of the host (src/page-mode.ts). */
  videoValues: SettingValues;
  /** The language of the narration of the current video (#1429), from its theme: the dialog of the
   * voices groups the voices by its locales. */
  language: NarrationLanguage;
  /** The voices of the current video. Null before the page chose a video. */
  offered: Offered | null | undefined;
  /** The host has the setting of the mode (aula-cloud): the menu has no Appearance row. */
  hostMode: boolean;
  /** The browser speaks on this page: it mixes the music too. */
  speaks: boolean;
  /** The player of the page. */
  page: PlayerPage;
  /** The dialog of the voices shows. */
  dialog: boolean;
  /** The Info dialog shows: the facts of the voice, the version of aula and the commit (#1203). */
  info: boolean;
  /** The player's own context menu (a right-click or a long press on the player), at its point
   * in the player, in CSS pixels; null when it is closed. */
  context: { x: number; y: number } | null | undefined;
  /** The video that plays, and the fields of its theme that give the video's value of
   * a setting: null before its times came. */
  video: { name: string; theme: VideoTheme | null | undefined } | null | undefined;
  /** The toast: its id, and its text. */
  toast: { id: number; text: string } | null | undefined;
  /** The last id of a toast or of a countdown: the timer of an old one changes nothing. */
  ids: number;
  /** The controls over the picture. */
  controls: Controls;
  /** The selected tab: its panel is the one that shows. It is not kept: a page starts on
   * Chapters. */
  tab: ListPanel;
  /** What the viewer opened in the article of `video`: its Markdown, or its text at the chapter
   * `chapter` (-1: its top). It is not kept: the article of a video starts with its text at its top. */
  article: { video: string; markdown: boolean; chapter: number } | null | undefined;
  /** The browser has the full screen API: the full screen button shows, and F works. */
  canFullscreen: boolean;
  /** A video is chosen: the center buttons and the shortcut keys work. */
  chosen: boolean;
  autoplay: Autoplay;
}

/** The autoplay of the next video. The countdown runs while the video is at its end, the player shows, the setting is on,
 * there is a next video, and no menu and no dialog is open (`counted`). */
interface Autoplay {
  /** The video that comes next. Null: none, or the page does not know it yet. */
  next: string | null | undefined;
  /** The switch shows: the last video that the page knows about has a next one. */
  offered: boolean;
  /** The video is at its end. */
  ended: boolean;
  /** The view of the player shows, and not the article or the slides. */
  shows: boolean;
  /** The countdown of this end is over: the viewer canceled it, or a video opens. */
  stopped: boolean;
  /** The countdown that runs, with the seconds that are left. */
  countdown: { id: number; left: number } | null | undefined;
}

/** An item of the Captions submenu that sets the captions. */
type PickId = "show:on" | "show:off" | `size:${CaptionSize}`;

/** An item of the Caption colours submenu that sets the colours of the captions (#1159). */
type ColorsId = `colors:${CaptionColors}`;

/** An item of the Highlight spoken word submenu that sets the mark of the spoken word in the captions. */
type WordsId = "words:off" | "words:on";

/** An item of the Appearance submenu that sets the mode of the page (#1214). */
type ModeId = `mode:${PageMode}`;

/** An item of the Speed submenu that sets the speed. */
type SpeedId = `speed:${Speed}`;

/** An item of the Resolution submenu that sets the size of the picture. */
type ResolutionId = `resolution:${Resolution}`;

/** The item of a submenu that sets its setting to Auto: "Auto · …", with the video's value (for the
 * mode, the browser's; for the resolution, the one for this computer). */
type ResetId = `reset:${SettingRow}`;

/** A number field of the Music submenu (#1115): an input in the markup. */
export type FieldId =
  | "mix:level"
  | `mix:${keyof BedMix["ducksDb"]}`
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
  | ResolutionId
  | ModeId;

/** True when `id` is a row of the menu. */
const isMenuRow = (id: string): id is MenuRowId => id in MENU_ROWS;

/** The rows of the panel `panel`, in the order of the menu. */
export const rowsIn = (panel: "main" | "advanced"): MenuRowId[] =>
  Object.keys(MENU_ROWS)
    .filter(isMenuRow)
    .filter((row) => MENU_ROWS[row].panel === panel);

/** The items of the submenu of the row `row`: the options of its groups, in order. */
const optionItems = (row: keyof typeof MENU_OPTIONS): ItemId[] =>
  MENU_OPTIONS[row].flatMap((group) => group.map((option) => option.id));

/** The items of each panel, in the order of the menu. The main panel has the rows that a viewer
 * uses; the Advanced submenu has the others (#1245), with Info last. */
const PANELS: Record<Panel, readonly ItemId[]> = {
  main: rowsIn("main"),
  advanced: ["back:advanced", ...rowsIn("advanced"), "info"],
  captions: ["back:captions", "reset:captions", ...optionItems("captions")],
  colors: ["back:colors", "reset:colors", ...optionItems("colors")],
  words: ["back:words", "reset:words", ...optionItems("words")],
  speed: ["back:speed", "reset:speed", ...optionItems("speed")],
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
  resolution: ["back:resolution", "reset:resolution", ...optionItems("resolution")],
  mode: ["back:mode", "reset:mode", ...optionItems("mode")],
};

/** A number field of the mix: its lowest value (null: none), and its number in a mix. */
interface Field {
  min: number | null | undefined;
  get(value: BedMix): number;
  set(value: BedMix, n: number): BedMix;
}

/** A field of the mix: the distance under the voice in LU or a time in seconds (both 0 or more),
 * or decibels. */
const mixField = (
  key: "underVoiceLu" | "cardDuckDb" | "holdSeconds" | "duckLeadSeconds" | "releaseDelaySeconds" | "duckReleaseSeconds",
): Field => ({
  min: key.endsWith("Db") ? null : 0,
  get: (value) => value[key],
  set: (value, n) => ({ ...value, [key]: n }),
});

/** The field of the duck of an instrument, in decibels. */
const duck = (name: keyof BedMix["ducksDb"]): Field => ({
  min: null,
  get: (value) => value.ducksDb[name],
  set: (value, n) => ({ ...value, ducksDb: { ...value.ducksDb, [name]: n } }),
});

/** The number fields of the Music submenu. */
const FIELDS: Record<FieldId, Field> = {
  "mix:level": mixField("underVoiceLu"),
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
  return FIELDS[id].get(setting(state, "mix"));
}

/** The speed of each item of the Speed submenu. */
const SPEED_PICKS = new Map(SPEED_OPTIONS.map((option) => [option.id, option.value] as const));

/** True when `item` is an item of the Speed submenu. */
const isSpeedId = (item: ItemId): item is SpeedId => SPEED_OPTIONS.some((option) => option.id === item);

/** The size of the picture of each item of the Resolution submenu. */
const RESOLUTION_PICKS = new Map<ItemId, Resolution>(RESOLUTION_OPTIONS.map(({ id, value }) => [id, value]));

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
  ...PANELS.mix,
  ...PANELS.resolution,
  ...PANELS.mode,
];

/** True when `id` is the id of an item. */
export const isItem = (id: string): id is ItemId => ITEMS.some((item) => item === id);

/** The keys of the open menu that the state handles. Enter and Space click the item. */
const MENU_KEYS = ["ArrowDown", "ArrowUp", "Home", "End", "ArrowRight", "ArrowLeft", "Escape", "Tab"] as const;
export type MenuKey = (typeof MENU_KEYS)[number];
/** True when `key` is a key of the open menu that the state handles. */
export const isMenuKey = (key: string): key is MenuKey => MENU_KEYS.some((known) => known === key);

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
  /** A click on the backdrop of the open menu, or out of the player. */
  | { type: "outside click" }
  | { type: "captions click" }
  | { type: "autoplay click" }
  /** "Cancel" of the countdown to the next video. */
  | { type: "cancel click" }
  /** The write button: the viewer writes on this video. */
  | { type: "write click" }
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
  // The app.
  /** The mode of the browser or of the host (src/page-mode.ts), at the start and at each change. */
  | { type: "scheme"; mode: PageMode }
  /** The size of the picture that the player chose for this computer (src/render/resolution.ts), at each change. */
  | { type: "auto resolution"; resolution: Resolution }
  /** The voices of the video that opens, and the kept choice of one of them. */
  | { type: "offer narrators"; offered: Offered; narrator: Choice<string> }
  /** The kept settings, read one time at the start. */
  | { type: "kept"; settings: Choices }
  /** The video `name` plays, with the fields `theme` of its theme (null before its times came). */
  | { type: "video"; name: string; theme: VideoTheme | null | undefined }
  /** The time of the toast `id` ended. */
  | { type: "toast expired"; id: number }
  // The controls over the picture (#1039). `at` is the time of the event.
  /** The facts of the browser, at the start: the page has no hover (a phone), and it has the full
   * screen API. */
  | { type: "browser"; touch: boolean; fullscreen: boolean }
  /** A video is chosen. */
  | { type: "chosen" }
  /** The video plays, or not (it is paused, it waits, it ended). */
  | { type: "playing"; playing: boolean }
  /** A pointer went down on the player: `control` when it is on a control. */
  | { type: "pointer down"; input: Input; control: boolean; at: number }
  /** The mouse moved over the player, or left it. */
  | { type: "mouse move"; at: number }
  | { type: "mouse leave" }
  /** The mouse is over the control bar, or not. */
  | { type: "bar hover"; over: boolean }
  /** A click or a tap on the picture. None comes while a menu is open: its backdrop gets the click. */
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
  /** The viewer selected a tab, with a click or a key. */
  | { type: "tab click"; tab: ListPanel }
  /** The viewer opened the text or the Markdown of an article, or went to a chapter of it. */
  | { type: "article click"; article: NonNullable<UiState["article"]> }
  /** The video that comes after the one that plays: null for none. Not known: the page gets the answer later. */
  | { type: "next"; name: string | null | undefined; known: boolean }
  /** The video came to its end, or left it. */
  | { type: "ended"; ended: boolean }
  /** The view of the player shows, or another one. */
  | { type: "player view"; shows: boolean }
  /** A video opens: a click, or the end of the countdown. */
  | { type: "opens" }
  /** The countdown `id` runs for `passed` milliseconds. */
  | { type: "countdown"; id: number; passed: number }
  /** Full screen started, but the screen did not turn to landscape. */
  | { type: "lock failed" };

/** What the state gives the focus to: the settings button, the context menu, the next video of the end screen, or an item of the menu.
 * The dialogs and the tabs are Kumo's: they move the focus in them, and a dialog that closes gives it to
 * the settings button (src/pages/dialogs.tsx). */
export type FocusTarget = "settings" | "context" | "next" | ItemId;

export type UiEffect =
  /** Keep the state's choice of the setting (`writeSetting`). */
  | { kind: "keep"; setting: SettingName }
  /** The player plays at the state's speed. */
  | { kind: "speed" }
  /** The music plays with the state's mix. */
  | { kind: "mix" }
  /** Move the focus to `target`. */
  | { kind: "focus"; target: FocusTarget }
  /** The sound plays at the state's volume (`level`). */
  | { kind: "volume" }
  /** Go into full screen, or out of it. */
  | { kind: "fullscreen" }
  /** The player waits for the first sound of the voice `voice` at its place (`Player.expect`). */
  | { kind: "expect"; voice: string }
  /** The video plays the voice `voice`, from the place that plays. */
  | { kind: "use voice"; voice: string }
  /** The toast `id` hides after `ms`. */
  | { kind: "toast timer"; id: number; ms: number }
  /** The player plays or pauses. */
  | { kind: "toggle" }
  /** The player jumps `seconds` from its position, inside the video. */
  | { kind: "jump"; seconds: number }
  /** The time of the controls ends after `ms`: the event `awake end`. */
  | { kind: "awake timer"; ms: number }
  /** The focus leaves the controls. */
  | { kind: "blur" }
  /** The event `countdown` comes each second, while the countdown `id` runs. */
  | { kind: "countdown"; id: number }
  /** The video `name` opens and plays, as a click on it does. */
  | { kind: "choose"; name: string };

/** The result of an event: the new state, and the effects to do. */
export interface Step {
  state: UiState;
  effects: readonly UiEffect[];
}

/** The state before the app reads the kept settings: each setting at the video's value, which is
 * its default, the menu closed, and no voice to pick. */
export function startState(language: NarrationLanguage, page: PlayerPage, hostMode: boolean, speaks: boolean): UiState {
  return {
    menu: { open: false },
    settings: {
      narrator: VIDEO,
      captions: VIDEO,
      captionColors: VIDEO,
      captionWords: VIDEO,
      autoplay: VIDEO,
      speed: VIDEO,
      volume: VIDEO,
      mix: VIDEO,
      resolution: VIDEO,
      mode: VIDEO,
    },
    videoValues: videoValues(null, SETTINGS_DEFAULTS.mode, SETTINGS_DEFAULTS.resolution, null),
    language,
    offered: null,
    hostMode,
    speaks,
    page,
    dialog: false,
    info: false,
    context: null,
    video: null,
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
    article: null,
    canFullscreen: false,
    chosen: false,
    autoplay: { next: null, offered: false, ended: false, shows: true, stopped: false, countdown: null },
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

/** The mode of the page (#1214): the mode of the host, else the mode setting (Auto: the browser's mode). */
export const pageMode = (state: UiState): PageMode =>
  state.hostMode ? state.videoValues.mode : setting(state, "mode");

/** The voice of the viewer in `state`: the host knows its times (ADR 57). Null before the page has the voices of the
 * video. */
export const shownVoice = (state: UiState): string | null | undefined =>
  state.offered == null ? null : setting(state, "narrator");

/** The facts of the voice of the viewer in `state`. Null before the page has the voices of the video. */
export const voiceFacts = (state: UiState): PlayerVoice | null | undefined => {
  const id = shownVoice(state);
  return state.offered?.voices.find((voice) => voice.id === id);
};

/** True when the row `item` of the menu shows: the Narrator row when the video has two or
 * more voices, the Music row when the browser speaks (on another page the music is in the files of the sound), the
 * Appearance row when the host does not set the mode. */
export function rowShown(state: UiState, item: ItemId): boolean {
  if (item === "narrator") return state.offered != null && state.offered.voices.length > 1;
  if (item === "mix") return state.speaks;
  return item !== "mode" || !state.hostMode;
}

/** The items of the menu panel that shows, in order; none while the menu is closed. */
export function items(state: UiState): readonly ItemId[] {
  if (!state.menu.open) return [];
  return PANELS[state.menu.panel].filter((item) => rowShown(state, item));
}

/** The output level of `state`: 0 when muted. */
export const level = (state: UiState): number => {
  const { level: value, muted } = setting(state, "volume");
  return muted ? 0 : value;
};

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

/** The settings that a submenu or a control of the bar changes. */
type Changed =
  | "captions"
  | "captionColors"
  | "captionWords"
  | "autoplay"
  | "speed"
  | "volume"
  | "mix"
  | "resolution"
  | "mode";

/** The effect of a change of each of these settings, after it is kept: the player plays at a new
 * speed or volume, and the music at a new mix. */
const AFTER: Record<Changed, readonly UiEffect[]> = {
  captions: [],
  captionColors: [],
  captionWords: [],
  autoplay: [],
  speed: [{ kind: "speed" }],
  volume: [{ kind: "volume" }],
  mix: [{ kind: "mix" }],
  resolution: [],
  mode: [],
};

/** The setting after the viewer changes it (a pick: the viewer's value; the reset: the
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
  return change(state, "mix", viewer(field.set(setting(state, "mix"), value)));
}

/** The captions after the viewer sets them to `value`. */
const captions = (state: UiState, value: KeptCaptions): Step => change(state, "captions", viewer(value));

/** The sound after the viewer mutes it or turns it on: the slider keeps its value. */
const toggledSound = (state: UiState): Step => {
  const { level: value, muted } = setting(state, "volume");
  return change(state, "volume", viewer({ level: value, muted: !muted }));
};

/** The menu closed. A typed text stays: the field applies it when it loses the focus. */
const closedMenu = (state: UiState): UiState["menu"] => ({ open: false, typed: state.menu.typed });

/** Whether the viewer opened the settings menu, the context menu or a dialog. */
export const opensPart = (state: Pick<UiState, "menu" | "context" | "dialog" | "info">): boolean =>
  state.menu.open || state.context != null || state.dialog || state.info;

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
  mix: () => "mix:level",
  resolution: (state) => `resolution:${setting(state, "resolution")}`,
  mode: (state) => `mode:${setting(state, "mode")}`,
  advanced: () => "words",
};

/** The submenu of the row `row`, with the focus on its item of `FOCUS`. */
const submenu = (state: UiState, row: Row): Step => show(state, row, () => FOCUS[row](state));

/** The panel of the row of each submenu: Back and Left go to it. */
const PARENT: Record<Row, Panel> = {
  captions: "main",
  speed: "main",
  resolution: "main",
  advanced: "main",
  words: "advanced",
  colors: "advanced",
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
 * "Auto · …" item sets the setting of its submenu to the video's value, and the other items of a
 * submenu set the captions or the speed. A click in a number field changes nothing: its change
 * does (`field change`). */
function menuClick(state: UiState, item: ItemId): Step {
  if (isField(item)) return same(state);
  const speed = isSpeedId(item) ? SPEED_PICKS.get(item) : undefined;
  if (speed != null) return change(state, "speed", viewer(speed));
  const resolution = RESOLUTION_PICKS.get(item);
  if (resolution != null) return change(state, "resolution", viewer(resolution));
  switch (item) {
    case "narrator":
      return same({ ...state, menu: closedMenu(state), dialog: true });
    case "info":
      return same({ ...state, menu: closedMenu(state), info: true });
    case "captions":
    case "colors":
    case "words":
    case "speed":
    case "mix":
    case "resolution":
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
    case "back:mix":
      return back(state, "mix");
    case "back:resolution":
      return back(state, "resolution");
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
    case "reset:mix":
      return change(state, "mix", VIDEO);
    case "reset:resolution":
      return change(state, "resolution", VIDEO);
    case "reset:mode":
      return change(state, "mode", VIDEO);
    case "mode:light":
    case "mode:dark":
      return change(state, "mode", viewer(item === "mode:dark" ? "dark" : "light"));
    default:
      return isPickId(item) ? captions(state, PICKS[item](setting(state, "captions"))) : same(state);
  }
}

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
        return toggledSound(state);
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

/** Whether the article of `video` shows its Markdown. */
export const showsMarkdown = ({ article }: Pick<UiState, "article">, video: string | null | undefined): boolean =>
  article != null && article.video === video && article.markdown;

/** The name of the voice `id` of the video in the menu and in the dialog of the voices: none before the page
 * chose a video. */
export const shownName = ({ offered }: Pick<UiState, "offered">, id: string): string =>
  offered?.voices.find((voice) => voice.id === id)?.name ?? "";

/** The viewer chose the voice `picked` for the video: the browser keeps it, and the video plays it. From the
 * pick to the first sound of the new voice, the player waits once, at its place. */
function pick(state: UiState, picked: Choice<string>): Step {
  const next = withChoice(state, "narrator", picked);
  const voice = setting(next, "narrator");
  return {
    state: next,
    effects: [
      { kind: "expect", voice },
      { kind: "keep", setting: "narrator" },
      { kind: "use voice", voice },
    ],
  };
}

/** `state` with `changes` of the autoplay. */
const withAutoplay = (state: UiState, changes: Partial<Autoplay>): UiState => ({
  ...state,
  autoplay: { ...state.autoplay, ...changes },
});

/** The countdown `id` runs for `passed` milliseconds. At its end, the next video opens. */
function countdown(state: UiState, id: number, passed: number): Step {
  const { countdown: runs, next } = state.autoplay;
  if (runs?.id !== id || next == null) return same(state);
  const left = COUNTDOWN - Math.round(passed / 1000);
  if (left > 0) return same(withAutoplay(state, { countdown: { id, left } }));
  return { state: withAutoplay(state, { stopped: true }), effects: [{ kind: "choose", name: next }] };
}

/** `step` with the countdown that its state asks for: each event that makes the state ask for it starts a new one, and each
 * event after which the state does not ask for it stops it. */
function counted({ state, effects }: Step): Step {
  const { next, ended, shows, stopped, countdown: runs } = state.autoplay;
  const counts = ended && shows && !stopped && next != null && setting(state, "autoplay") && !opensPart(state);
  if (counts === (runs != null)) return { state, effects };
  if (!counts) return { state: withAutoplay(state, { countdown: null }), effects };
  const id = state.ids + 1;
  return {
    state: { ...withAutoplay(state, { countdown: { id, left: COUNTDOWN } }), ids: id },
    effects: [...effects, { kind: "countdown", id }],
  };
}

/** The one place that changes the state. Pure. The captions button and "Show" of the menu are one
 * setting. The settings button opens and closes the menu: a click (or Enter, Space) opens it on its
 * first row, Down on its first row and Up on its last row. A click out of the menu closes it. A
 * change of the volume turns the sound on. */
export const reduce = (state: UiState, event: UiEvent): Step => counted(step(state, event));

/** The step of `event`, before the countdown. */
function step(state: UiState, event: UiEvent): Step {
  switch (event.type) {
    case "settings click":
      if (state.context != null) return same({ ...state, context: null });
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
    case "autoplay click":
      return change(state, "autoplay", viewer(!setting(state, "autoplay")));
    case "cancel click":
      return { state: withAutoplay(state, { stopped: true }), effects: [{ kind: "focus", target: "next" }] };
    case "write click":
    case "opens":
      return same(withAutoplay(state, { stopped: true }));
    case "next": {
      const offered = event.known ? event.name != null : state.autoplay.offered;
      return same(withAutoplay(state, { next: event.name, offered }));
    }
    case "ended":
      return same(withAutoplay(state, { ended: event.ended, stopped: false }));
    case "player view":
      return same(withAutoplay(state, { shows: event.shows }));
    case "countdown":
      return countdown(state, event.id, event.passed);
    case "mute click":
      return toggledSound(state);
    case "volume":
      return change(state, "volume", viewer({ level: event.value, muted: false }));
    case "fullscreen click":
      return { state, effects: [{ kind: "fullscreen" }] };
    case "dialog closed":
      return same({ ...state, dialog: false });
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
      return same({ ...state, info: false });
    case "voice click":
      return pick({ ...state, dialog: false }, event.picked == null ? VIDEO : viewer(event.picked));
    case "offer narrators":
      return same({
        ...state,
        offered: event.offered,
        settings: { ...state.settings, narrator: event.narrator },
        videoValues: { ...state.videoValues, narrator: event.offered.initial },
      });
    case "kept":
      // The sound takes the kept volume.
      return { state: { ...state, settings: event.settings }, effects: [{ kind: "volume" }] };
    case "scheme":
      return same({ ...state, videoValues: { ...state.videoValues, mode: event.mode } });
    case "auto resolution":
      return same({ ...state, videoValues: { ...state.videoValues, resolution: event.resolution } });
    case "video":
      // A video whose times did not come keeps the video's values of the last one.
      return same({
        ...state,
        language: event.theme?.language ?? state.language,
        videoValues:
          event.theme == null
            ? state.videoValues
            : videoValues(event.theme, state.videoValues.mode, state.videoValues.resolution, state.offered?.initial),
        video: { name: event.name, theme: event.theme },
      });
    case "toast expired":
      return same(state.toast?.id === event.id ? { ...state, toast: null } : state);
    case "browser":
      return same({
        ...withControls(state, { input: event.touch ? "touch" : "mouse" }),
        canFullscreen: event.fullscreen,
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
    case "article click":
      return same({ ...state, article: event.article });
    case "lock failed":
      return toast(state, uiStrings(state.language).toast.turnDevice, TURN_MS);
    default:
      // A new event that `reduce` does not handle is a type error here.
      return event satisfies never;
  }
}
