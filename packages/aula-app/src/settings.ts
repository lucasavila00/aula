// The player's settings that the browser keeps (#1024, #1158): one key for each setting in the
// origin's `localStorage`, so a setting holds for each video of the site. Each setting is one of two
// choices (`Choice`): the video's value, with no key, or the viewer's value, with a key. The video's
// value comes from the theme of the video (`VideoTheme`); a setting with no field in the theme (the
// speed, the mark of the spoken word, the mix of the music) has its hard-wired default as the video's value. The app reads each key once, before the
// first build, and writes it when the viewer changes the setting: a pick keeps a key, and the reset
// ("Auto: the video's value") removes it. A kept value that is not valid here (bad JSON, a shape
// that its Beff parser rejects, for example from a newer version, or a voice id that is not in
// `NARRATORS`) is ignored: the setting is the video's value, and the key stays, so a newer player
// still finds its value. An error of the storage goes up: nothing here catches it.

import { isVoice, type Mode, type Theme, type Voice } from "@beff/aula-core";
import { MUSIC_MIX, type MusicMix } from "@beff/aula-narration";
import type { Pauses } from "@beff/aula-video";

import { type CaptionColors, type CaptionPosition, type CaptionSize, type KeptCaptions, Parsers } from "./parsers.ts";

/** The browser's storage of the settings: the page's `localStorage`. */
export type SettingStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The choice of a setting: the video's value (no key), or the viewer's value (a key). */
export type Choice<T> = { _tag: "video" } | { _tag: "viewer"; value: T };

/** The video's value of a setting. */
export const VIDEO: Choice<never> = { _tag: "video" };

/** The viewer's value `value` of a setting. */
export const viewer = <T>(value: T): Choice<T> => ({ _tag: "viewer", value });

/** A setting: its key, its value where the video gives none, and the kept shape of its choice. */
export interface Setting<T> {
  key: string;
  /** The video's value when the theme of the video has no field for the setting, and before the
   * build loads the video. */
  default: T;
  /** The kept shape of the viewer's value `value`. */
  keep(value: T): unknown;
  /** The choice of a kept value: the viewer's value, the video's value (a kept shape that says so,
   * as `{ _tag: "recommended" }` of the narrator), or not valid here. */
  parse(value: unknown): { success: true; data: Choice<T> } | { success: false };
}

/** The speeds of the player, in the order of the menu (#1151): the video plays this many times
 * faster, with the pitch of the voice kept. The menu has one option for each, so a new speed is
 * one edit here. */
export const SPEEDS = [1, 1.25, 1.5, 1.75, 2] as const;
export type Speed = (typeof SPEEDS)[number];

/** True when `speed` is one of the speeds of the player. */
const isSpeed = (speed: number): speed is Speed => SPEEDS.some((known) => known === speed);

/** The value of each setting. */
export interface SettingValues {
  narrator: Voice;
  captions: KeptCaptions;
  /** The place of the captions on the picture (#1159). */
  captionPosition: CaptionPosition;
  /** The colours of the captions (#1159). */
  captionColors: CaptionColors;
  /** The captions on the video mark the word that is spoken (#1198). */
  captionWords: boolean;
  speed: Speed;
  pauses: Pauses;
  mix: MusicMix;
  /** The mode of the page (#1214). Its "video's value" is the browser's (`prefers-color-scheme`):
   * Auto. */
  mode: Mode;
}

/** The name of a setting. */
export type SettingName = keyof SettingValues;

/** The choice of each setting. */
export type Choices = { [K in SettingName]: Choice<SettingValues[K]> };

/** The fields of the theme of a video that give the video's value of a setting
 * (`theme.narration.narrator`, `theme.captions`, and the pauses of `theme.narration`), its
 * mode (`theme.mode`): a forced mode wins over the mode setting, and the colours of the page
 * (#1157): its accent (`theme.page`) and the colour of the player box (`theme.picture.background`). */
export interface VideoTheme {
  narrator: Voice;
  captions: Theme["captions"];
  pauses: Pauses;
  mode: Theme["mode"];
  page: Theme["page"];
  background: Theme["picture"]["background"];
}

/** The key of the player's Appearance setting in `localStorage`: `{ "mode": "dark" }` (#1214). */
const MODE_KEY = "aula.mode";

/** The kept shape of a viewer's value that is the value itself (the captions, the speed). */
const plain =
  <T>(parser: { safeParse(value: unknown): { success: true; data: T } | { success: false } }) =>
  (value: unknown): ReturnType<Setting<T>["parse"]> => {
    const parsed = parser.safeParse(value);
    return parsed.success ? { success: true, data: viewer(parsed.data) } : { success: false };
  };

/** The kept shape of a viewer's value that is the value itself, where each number of the value is
 * finite and 0 or more except the fields in decibels (`...Db`): a pause or a time. */
const times =
  <T extends object>(parser: { safeParse(value: unknown): { success: true; data: T } | { success: false } }) =>
  (value: unknown): ReturnType<Setting<T>["parse"]> => {
    const parsed = plain(parser)(value);
    if (!parsed.success || parsed.data._tag === "video") return parsed;
    const valid = Object.entries(parsed.data.value).every(
      ([field, number]) => field.endsWith("Db") || (typeof number === "number" && number >= 0),
    );
    return valid ? parsed : { success: false };
  };

/** The settings of the player.
 *
 * The kept shapes are a public contract: they stay in the browsers of viewers across versions. A
 * change never gives an old key a new meaning. A new field is optional, and its absence means the
 * old behaviour; a new shape gets a new key (for example `aula.captions.v2`), and the old key is
 * then not read. A value that this player cannot parse (a newer `_tag`, a newer shape) is ignored and
 * kept: its key changes only when the viewer changes that setting.
 *
 * - `aula.narrator`: `{ "_tag": "picked", "narrator": "phonon/hugh" }` (#1040). The id of a voice
 *   that is not in `NARRATORS` is not valid here. `{ "_tag": "recommended" }` is the video's value.
 * - `aula.captions`: `{ "on": false, "size": "large" }`.
 * - `aula.captions.position`: `{ "position": "top" }` (#1159).
 * - `aula.captions.colors`: `{ "colors": "yellow-on-dark" }` (#1159).
 * - `aula.captionWords`: `{ "on": true }` (#1198).
 * - `aula.speed`: `{ "speed": 1.5 }` (#1151).
 * - `aula.pauses`: `{ "paragraphPauseSeconds": 2, "sentencePauseSeconds": 1 }` (#1115). A pause
 *   under 0 is not valid here.
 * - `aula.mix`: `MusicMix` of `@beff/aula-narration`, as `MUSIC_MIX`: `{ "levelDb": -12.6,
 *   "ducksDb": { "pulse": -14, "piano": -12, "pad": -11, "bass": -6 }, "cardDuckDb": -6,
 *   "holdSeconds": 4, "duckLeadSeconds": 1, "releaseDelaySeconds": 0.5, "duckReleaseSeconds": 5 }`
 *   (#1115). A time under 0 is not valid here.
 * - `aula.mode`: `{ "mode": "dark" }` (#1214). No key is Auto: the browser's mode. */
export const SETTINGS: { [K in SettingName]: Setting<SettingValues[K]> } = {
  narrator: {
    key: "aula.narrator",
    default: "aula/aula",
    keep: (narrator) => ({ _tag: "picked", narrator }),
    parse: (value) => {
      const parsed = Parsers.NarratorSetting.safeParse(value);
      if (!parsed.success) return { success: false };
      const kept = parsed.data;
      if (kept._tag === "recommended") return { success: true, data: VIDEO };
      const { narrator } = kept;
      return isVoice(narrator) ? { success: true, data: viewer(narrator) } : { success: false };
    },
  },
  captions: {
    key: "aula.captions",
    default: { on: true, size: "medium" },
    keep: (captions) => captions,
    parse: plain(Parsers.KeptCaptions),
  },
  captionPosition: {
    key: "aula.captions.position",
    default: "bottom",
    keep: (position) => ({ position }),
    parse: (value) => {
      const parsed = Parsers.KeptCaptionPosition.safeParse(value);
      return parsed.success ? { success: true, data: viewer(parsed.data.position) } : { success: false };
    },
  },
  captionColors: {
    key: "aula.captions.colors",
    default: "white-on-dark",
    keep: (colors) => ({ colors }),
    parse: (value) => {
      const parsed = Parsers.KeptCaptionColors.safeParse(value);
      return parsed.success ? { success: true, data: viewer(parsed.data.colors) } : { success: false };
    },
  },
  captionWords: {
    key: "aula.captionWords",
    default: false,
    keep: (on) => ({ on }),
    parse: (value) => {
      const parsed = Parsers.KeptCaptionWords.safeParse(value);
      return parsed.success ? { success: true, data: viewer(parsed.data.on) } : { success: false };
    },
  },
  speed: {
    key: "aula.speed",
    default: 1,
    keep: (speed) => ({ speed }),
    parse: (value) => {
      const parsed = Parsers.KeptSpeed.safeParse(value);
      return parsed.success && isSpeed(parsed.data.speed)
        ? { success: true, data: viewer(parsed.data.speed) }
        : { success: false };
    },
  },
  pauses: {
    key: "aula.pauses",
    default: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    keep: (pauses) => pauses,
    parse: times(Parsers.KeptPauses),
  },
  mix: {
    key: "aula.mix",
    default: MUSIC_MIX,
    keep: (mix) => mix,
    parse: times(Parsers.KeptMix),
  },
  mode: {
    key: MODE_KEY,
    default: "light",
    keep: (mode) => ({ mode }),
    parse: (value) => {
      const parsed = Parsers.KeptMode.safeParse(value);
      return parsed.success ? { success: true, data: viewer(parsed.data.mode) } : { success: false };
    },
  },
};

/** An option of a setting in the menu: the id of its item, the value that it picks, and its text. */
export interface MenuOption<T> {
  id: string;
  value: T;
  label: string;
}

/** A group of options of a setting: its label, and its options. */
export interface MenuGroup<T> {
  label: string;
  options: readonly MenuOption<T>[];
}

/** The option of each speed in the Speed submenu: "1×", "1.25×". */
export const SPEED_OPTIONS: readonly (MenuOption<Speed> & { id: `speed:${Speed}` })[] = SPEEDS.map((speed) => ({
  id: `speed:${speed}`,
  value: speed,
  label: `${speed}×`,
}));

/** A row of the settings menu: the label of its row and of its panel, the panel that holds it, the
 * setting that it shows (none for the Advanced row), and the note at the top of its submenu
 * (#1266: it is also the accessible description of the row; none for the Narrator row, whose
 * dialog explains itself). */
interface MenuRow {
  label: string;
  panel: "main" | "advanced";
  setting?: SettingName;
  note?: string;
}

/** The rows of the settings menu, in the order of each panel: the main panel has the rows that a
 * viewer uses, and the Advanced panel has the others (#1245). A row with a setting shows the
 * value of the setting, and opens its submenu (or, for the narrator, its dialog). */
export const MENU_ROWS = {
  captions: {
    label: "Captions",
    panel: "main",
    setting: "captions",
    note: "Show or hide the captions on the video, and set their size. The C key also shows or hides them.",
  },
  narrator: { label: "Narrator", panel: "main", setting: "narrator" },
  speed: {
    label: "Speed",
    panel: "main",
    setting: "speed",
    note: "How fast the video plays. The voice keeps its pitch.",
  },
  advanced: {
    label: "Advanced",
    panel: "main",
    note: "Settings that most viewers do not change: the look of the captions, the pauses, the music and the light or dark page.",
  },
  words: {
    label: "Highlight spoken word",
    panel: "advanced",
    setting: "captionWords",
    note: "Marks each word in the captions on the video while the narrator says it. The transcript always marks it.",
  },
  position: {
    label: "Caption position",
    panel: "advanced",
    setting: "captionPosition",
    note: "Shows the captions at the bottom or at the top of the video.",
  },
  colors: {
    label: "Caption colours",
    panel: "advanced",
    setting: "captionColors",
    note: "The colour of the caption text and the box behind it.",
  },
  pauses: {
    label: "Pauses",
    panel: "advanced",
    setting: "pauses",
    note: "The silence between paragraphs and between sentences of the narration, in seconds. A change makes the video again.",
  },
  mix: {
    label: "Music",
    panel: "advanced",
    setting: "mix",
    note: 'The level of the background music, and how much it goes down ("ducks") while the narrator speaks or a title card shows. A change makes the video again.',
  },
  mode: {
    label: "Appearance",
    panel: "advanced",
    setting: "mode",
    note: "A light or a dark page.",
  },
} as const satisfies Record<string, MenuRow>;

/** The id of a row of the settings menu. */
export type MenuRowId = keyof typeof MENU_ROWS;

/** The options of each setting that the menu shows as radio items: the captions have two groups
 * (Show and Size), and each other setting has one, labelled as its row. */
export const MENU_OPTIONS = {
  captions: [
    {
      label: "Show",
      options: [
        { id: "show:off", value: false, label: "Off" },
        { id: "show:on", value: true, label: "On" },
      ],
    },
    {
      label: "Size",
      options: [
        { id: "size:small", value: "small", label: "Small" },
        { id: "size:medium", value: "medium", label: "Medium" },
        { id: "size:large", value: "large", label: "Large" },
      ],
    },
  ],
  position: [
    {
      label: MENU_ROWS.position.label,
      options: [
        { id: "position:bottom", value: "bottom", label: "Bottom" },
        { id: "position:top", value: "top", label: "Top" },
      ],
    },
  ],
  colors: [
    {
      label: MENU_ROWS.colors.label,
      options: [
        { id: "colors:white-on-dark", value: "white-on-dark", label: "White on dark" },
        { id: "colors:yellow-on-dark", value: "yellow-on-dark", label: "Yellow on dark" },
      ],
    },
  ],
  words: [
    {
      label: MENU_ROWS.words.label,
      options: [
        { id: "words:off", value: false, label: "Off" },
        { id: "words:on", value: true, label: "On" },
      ],
    },
  ],
  speed: [{ label: MENU_ROWS.speed.label, options: SPEED_OPTIONS }],
  mode: [
    {
      label: MENU_ROWS.mode.label,
      options: [
        { id: "mode:light", value: "light", label: "Light" },
        { id: "mode:dark", value: "dark", label: "Dark" },
      ],
    },
  ],
} as const satisfies {
  captions: readonly [MenuGroup<boolean>, MenuGroup<CaptionSize>];
  position: readonly [MenuGroup<CaptionPosition>];
  colors: readonly [MenuGroup<CaptionColors>];
  words: readonly [MenuGroup<boolean>];
  speed: readonly [MenuGroup<Speed>];
  mode: readonly [MenuGroup<Mode>];
};

/** The video's value of each setting: the field of `theme`, else the default of the setting (the
 * speed and the mix, and each setting before the build loads the video). The mode's is `scheme`,
 * the browser's mode (Auto). */
export const videoValues = (theme: VideoTheme | null, scheme: Mode): SettingValues => ({
  narrator: theme?.narrator ?? SETTINGS.narrator.default,
  captions: theme ? { on: theme.captions.on, size: theme.captions.size } : SETTINGS.captions.default,
  captionPosition: theme?.captions.position ?? SETTINGS.captionPosition.default,
  captionColors: theme?.captions.colors ?? SETTINGS.captionColors.default,
  captionWords: SETTINGS.captionWords.default,
  speed: SETTINGS.speed.default,
  pauses: theme?.pauses ?? SETTINGS.pauses.default,
  mix: SETTINGS.mix.default,
  mode: scheme,
});

/** The value of a setting with the choice `choice`, where the video's value is `video`. */
export const valueOf = <T>(choice: Choice<T>, video: T): T => (choice._tag === "video" ? video : choice.value);

/** The value of `text` as JSON, or undefined when it is not JSON (#1024: a kept value that is not
 * valid). `JSON.parse` reports bad JSON only by a throw: this is its one adapter. */
function json(text: string): unknown {
  try {
    return JSON.parse(text);
    // oxlint-disable-next-line aula/no-catch -- bad kept JSON is a value that is not valid (#1024); any other error goes up
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** The kept choice of `setting`: the video's value when it has no key, or when its kept value is
 * not valid here (and then its key stays). */
export function readSetting<T>(store: SettingStore, setting: Setting<T>): Choice<T> {
  const text = store.getItem(setting.key);
  if (text === null) return VIDEO;
  const parsed = setting.parse(json(text));
  return parsed.success ? parsed.data : VIDEO;
}

/** The kept choice of each setting. */
export const readSettings = (store: SettingStore): Choices => ({
  narrator: readSetting(store, SETTINGS.narrator),
  captions: readSetting(store, SETTINGS.captions),
  captionPosition: readSetting(store, SETTINGS.captionPosition),
  captionColors: readSetting(store, SETTINGS.captionColors),
  captionWords: readSetting(store, SETTINGS.captionWords),
  speed: readSetting(store, SETTINGS.speed),
  pauses: readSetting(store, SETTINGS.pauses),
  mix: readSetting(store, SETTINGS.mix),
  mode: readSetting(store, SETTINGS.mode),
});

/** Keeps `choice` for `setting`: the video's value removes the key, and the viewer's value writes
 * it. */
export function writeSetting<T>(store: SettingStore, setting: Setting<T>, choice: Choice<T>): void {
  if (choice._tag === "video") store.removeItem(setting.key);
  else store.setItem(setting.key, JSON.stringify(setting.keep(choice.value)));
}

/** Keeps `choice` for the setting `name`. */
export const keepChoice = <K extends SettingName>(store: SettingStore, name: K, choice: Choices[K]): void => {
  writeSetting(store, SETTINGS[name], choice);
};
