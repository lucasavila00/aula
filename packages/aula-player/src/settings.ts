// The player's settings that the browser keeps (#1024, #1158): one key for each setting in the
// origin's `localStorage`, so a setting holds for each video of each site of the origin (#2794). Each
// setting is one of two
// choices (`Choice`): the video's value, with no key, or the viewer's value, with a key. The video's
// value comes from the theme of the video (`VideoTheme`); a setting with no field in the theme (the
// speed, the volume, the autoplay, the mark of the spoken word, the mix of the music) has its hard-wired default as
// the video's value. The app reads each key once, before the
// first build, and writes it when the viewer changes the setting: a pick keeps a key, and the reset
// ("Auto · …") removes it. A kept value that is not valid here (bad JSON, a shape
// that its Beff parser rejects, or a voice id that is not a voice of the video) is
// ignored: the setting is the video's value, and the key stays, so a video that has the voice still
// finds its value. An error of the storage goes up: nothing here catches it.

import { type BedMix, type CaptionColors, type CaptionSize, DEFAULT_MIX, type NarrationLanguage } from "aula-engine";
import { parseJson } from "aula-contract/either";
import type { PageMode, ThemeCaptions } from "aula-contract";
import { type KeptCaptions, type KeptVolume, Parsers } from "./parsers.ts";
import type { UiStrings } from "./ui-catalog/index.ts";

/** The browser's storage of the settings: the page's `localStorage`. */
export type SettingStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The choice of a setting: the video's value (no key), or the viewer's value (a key). */
export type Choice<T> = { _tag: "video" } | { _tag: "viewer"; value: T };

/** The video's value of a setting. */
export const VIDEO: Choice<never> = { _tag: "video" };

/** The viewer's value `value` of a setting. */
export const viewer = <T>(value: T): Choice<T> => ({ _tag: "viewer", value });

/** A setting: its key and the kept shape of its choice. */
export interface Setting<T> {
  key: string;
  /** The kept shape of the viewer's value `value`. */
  keep(value: T): unknown;
  /** The viewer's value of a kept value on a page whose video has the voices `voices`,
   * or not valid here. */
  parse(value: unknown, voices: readonly string[]): { success: true; data: T } | { success: false };
}

/** The speeds of the player, in the order of the menu (#1151): the video plays this many times
 * faster, with the pitch of the voice kept. The menu has one option for each, so a new speed is
 * one edit here. */
export const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;
export type Speed = (typeof SPEEDS)[number];

/** True when `speed` is one of the speeds of the player. */
const isSpeed = (speed: number): speed is Speed => SPEEDS.some((known) => known === speed);

/** The sizes of the picture while the video plays, as a share of the width and of the height of the stage. */
export const RESOLUTIONS = [1, 0.75, 0.5, 0.25] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

/** True when `resolution` is one of the sizes of the picture. */
const isResolution = (resolution: number): resolution is Resolution =>
  RESOLUTIONS.some((known) => known === resolution);

/** The value of each setting. */
export interface SettingValues {
  narrator: string;
  captions: KeptCaptions;
  /** The colours of the captions (#1159). */
  captionColors: CaptionColors;
  /** The captions on the video mark the word that is spoken (#1198). */
  captionWords: boolean;
  /** At the end of a video, the next one opens after a countdown. */
  autoplay: boolean;
  speed: Speed;
  volume: KeptVolume;
  mix: BedMix;
  /** The size of the picture while the video plays. Its "video's value" is the size that the player chooses for this
   * computer (src/render/resolution.ts): Auto. */
  resolution: Resolution;
  /** The mode of the page (#1214). Its "video's value" is the browser's (`prefers-color-scheme`):
   * Auto. */
  mode: PageMode;
}

/** The name of a setting. */
export type SettingName = keyof SettingValues;

/** A setting of the settings menu: the volume has its slider in the control bar, and the autoplay its switch. */
export type MenuSetting = Exclude<SettingName, "volume" | "autoplay">;

/** The choice of each setting. */
export type Choices = { [K in SettingName]: Choice<SettingValues[K]> };

/** The fields of the theme of a video that give the video's value of a setting
 * (`theme.captions`). */
export interface VideoTheme {
  /** The language of the narration of the video (#1429), when the theme gives it. */
  language?: NarrationLanguage | null | undefined;
  captions: ThemeCaptions;
}

/** The key of the player's Appearance setting: `{ "mode": "dark" }` (#1214). */
const MODE_KEY = "aula.mode";

/** The kept shape of a viewer's value that is the value itself (the captions, the speed). */
const plain =
  <T>(parser: { safeParse(value: unknown): { success: true; data: T } | { success: false } }) =>
  (value: unknown): ReturnType<Setting<T>["parse"]> => {
    const parsed = parser.safeParse(value);
    return parsed.success ? { success: true, data: parsed.data } : { success: false };
  };

/** The kept shape of a viewer's value that is the value itself, where each number of the value is
 * finite and 0 or more except the fields in decibels (`...Db`): a time. */
const times =
  <T extends object>(parser: { safeParse(value: unknown): { success: true; data: T } | { success: false } }) =>
  (value: unknown): ReturnType<Setting<T>["parse"]> => {
    const parsed = plain(parser)(value);
    if (!parsed.success) return parsed;
    const valid = Object.entries(parsed.data).every(
      ([field, number]) => field.endsWith("Db") || (typeof number === "number" && number >= 0),
    );
    return valid ? parsed : { success: false };
  };

/** The settings of the player.
 *
 * The players of all releases on one origin share these keys. So a key keeps its shape, and a new
 * shape gets a new key. A value that this player cannot parse is ignored and kept: its key changes
 * only when the viewer changes that setting.
 *
 * - `aula.narrator`: `{ "narrator": "aula/george" }` (#1040): a voice of the video. The id of a voice
 *   that is not a voice of the video (`PlayerVideo.voices`), for
 *   example a voice of the site of another language, is not valid here: the video uses its
 *   initial voice.
 * - `aula.captions`: `{ "on": false, "size": "large" }`.
 * - `aula.captions.colors`: `{ "colors": "yellow-on-dark" }` (#1159).
 * - `aula.captionWords`: `{ "on": true }` (#1198).
 * - `aula.autoplay`: `{ "on": false }`.
 * - `aula.speed`: `{ "speed": 1.5 }` (#1151).
 * - `aula.volume`: `{ "level": 0.5, "muted": false }`. A level under 0 or over 1 is not valid here.
 * - `aula.mix`: `BedMix`, as the mix of the site: `{ "underVoiceLu": 28,
 *   "ducksDb": { "pulse": -14, "piano": -12, "pad": -11, "bass": -6 }, "cardDuckDb": -6,
 *   "holdSeconds": 4, "duckLeadSeconds": 1, "releaseDelaySeconds": 0.5, "duckReleaseSeconds": 5 }`
 *   (#1115). A distance or a time under 0 is not valid here.
 * - `aula.resolution`: `{ "resolution": 0.5 }`: one of `RESOLUTIONS`. No key is Auto: the player chooses the size.
 * - `aula.mode`: `{ "mode": "dark" }` (#1214). No key is Auto: the browser's mode. */
export const SETTINGS: { [K in SettingName]: Setting<SettingValues[K]> } = {
  narrator: {
    key: "aula.narrator",
    keep: (narrator) => ({ narrator }),
    parse: (value, voices) => {
      const parsed = Parsers.KeptNarrator.safeParse(value);
      return parsed.success && voices.includes(parsed.data.narrator)
        ? { success: true, data: parsed.data.narrator }
        : { success: false };
    },
  },
  captions: {
    key: "aula.captions",
    keep: (captions) => captions,
    parse: plain(Parsers.KeptCaptions),
  },
  captionColors: {
    key: "aula.captions.colors",
    keep: (colors) => ({ colors }),
    parse: (value) => {
      const parsed = Parsers.KeptCaptionColors.safeParse(value);
      return parsed.success ? { success: true, data: parsed.data.colors } : { success: false };
    },
  },
  captionWords: {
    key: "aula.captionWords",
    keep: (on) => ({ on }),
    parse: (value) => {
      const parsed = Parsers.KeptCaptionWords.safeParse(value);
      return parsed.success ? { success: true, data: parsed.data.on } : { success: false };
    },
  },
  autoplay: {
    key: "aula.autoplay",
    keep: (on) => ({ on }),
    parse: (value) => {
      const parsed = Parsers.KeptAutoplay.safeParse(value);
      return parsed.success ? { success: true, data: parsed.data.on } : { success: false };
    },
  },
  speed: {
    key: "aula.speed",
    keep: (speed) => ({ speed }),
    parse: (value) => {
      const parsed = Parsers.KeptSpeed.safeParse(value);
      return parsed.success && isSpeed(parsed.data.speed)
        ? { success: true, data: parsed.data.speed }
        : { success: false };
    },
  },
  volume: {
    key: "aula.volume",
    keep: (volume) => volume,
    parse: (value) => {
      const parsed = Parsers.KeptVolume.safeParse(value);
      return parsed.success && parsed.data.level >= 0 && parsed.data.level <= 1
        ? { success: true, data: parsed.data }
        : { success: false };
    },
  },
  mix: {
    key: "aula.mix",
    keep: (mix) => mix,
    parse: times(Parsers.BedMix),
  },
  resolution: {
    key: "aula.resolution",
    keep: (resolution) => ({ resolution }),
    parse: (value) => {
      const parsed = Parsers.KeptResolution.safeParse(value);
      return parsed.success && isResolution(parsed.data.resolution)
        ? { success: true, data: parsed.data.resolution }
        : { success: false };
    },
  },
  mode: {
    key: MODE_KEY,
    keep: (mode) => ({ mode }),
    parse: (value) => {
      const parsed = Parsers.KeptMode.safeParse(value);
      return parsed.success ? { success: true, data: parsed.data.mode } : { success: false };
    },
  },
};

/** The default of each setting. The narrator has none: it is of the video. */
export const SETTINGS_DEFAULTS = {
  captions: { on: true, size: "medium" },
  captionColors: "white-on-dark",
  captionWords: false,
  autoplay: true,
  speed: 1,
  volume: { level: 1, muted: false },
  mix: DEFAULT_MIX,
  resolution: 1,
  mode: "light",
} satisfies Omit<SettingValues, "narrator">;

/** An option of a setting in the menu: the id of its item, and the value that it picks. Its text is in the
 * strings of the language, under its id. The text of a speed or a resolution is the same in each language, so its option
 * has it. */
export type MenuOption<T> =
  | { id: keyof UiStrings["menu"]["options"]; value: T }
  | { id: `speed:${Speed}` | `resolution:${Resolution}`; value: T; label: string };

/** The option of each speed in the Speed submenu: "1×", "1.25×". */
export const SPEED_OPTIONS: readonly Extract<MenuOption<Speed>, { label: string }>[] = SPEEDS.map((speed) => ({
  id: `speed:${speed}`,
  value: speed,
  label: `${speed}×`,
}));

/** The option of each size of the picture in the Resolution submenu: "100%", "75%". */
export const RESOLUTION_OPTIONS = RESOLUTIONS.map((resolution) => ({
  id: `resolution:${resolution}` as const,
  value: resolution,
  label: `${100 * resolution}%`,
}));

/** A row of the settings menu: the panel that holds it, and the setting that it shows (none for the
 * Advanced row). The strings of the language have its label and the note at the top of its submenu
 * (#1266), under its id. The Narrator row has no note: its dialog explains itself. */
interface MenuRow {
  panel: "main" | "advanced";
  setting?: MenuSetting | null | undefined;
}

/** The rows of the settings menu, in the order of each panel: the main panel has the rows that a
 * viewer uses, and the Advanced panel has the others (#1245). A row with a setting shows the
 * value of the setting, and opens its submenu (or, for the narrator, its dialog). */
export const MENU_ROWS = {
  captions: { panel: "main", setting: "captions" },
  narrator: { panel: "main", setting: "narrator" },
  speed: { panel: "main", setting: "speed" },
  resolution: { panel: "main", setting: "resolution" },
  advanced: { panel: "main" },
  words: { panel: "advanced", setting: "captionWords" },
  colors: { panel: "advanced", setting: "captionColors" },
  mix: { panel: "advanced", setting: "mix" },
  mode: { panel: "advanced", setting: "mode" },
} as const satisfies Record<string, MenuRow>;

/** The id of a row of the settings menu. */
export type MenuRowId = keyof typeof MENU_ROWS;

/** The groups of options of each setting that the menu shows as radio items: the captions have two
 * (Show and Size), and each other setting has one. */
export const MENU_OPTIONS = {
  captions: [
    [
      { id: "show:off", value: false },
      { id: "show:on", value: true },
    ],
    [
      { id: "size:small", value: "small" },
      { id: "size:medium", value: "medium" },
      { id: "size:large", value: "large" },
    ],
  ],
  colors: [
    [
      { id: "colors:white-on-dark", value: "white-on-dark" },
      { id: "colors:yellow-on-dark", value: "yellow-on-dark" },
    ],
  ],
  words: [
    [
      { id: "words:off", value: false },
      { id: "words:on", value: true },
    ],
  ],
  speed: [SPEED_OPTIONS],
  resolution: [RESOLUTION_OPTIONS],
  mode: [
    [
      { id: "mode:light", value: "light" },
      { id: "mode:dark", value: "dark" },
    ],
  ],
} as const satisfies {
  captions: readonly [readonly MenuOption<boolean>[], readonly MenuOption<CaptionSize>[]];
  colors: readonly [readonly MenuOption<CaptionColors>[]];
  words: readonly [readonly MenuOption<boolean>[]];
  speed: readonly [readonly MenuOption<Speed>[]];
  resolution: readonly [readonly MenuOption<Resolution>[]];
  mode: readonly [readonly MenuOption<PageMode>[]];
};

/** The video's value of each setting: the field of `theme`, or the default of the
 * setting (the captions, and each setting before the build loads the video). The narrator is `initial`, the
 * initial voice of this video ("" before its voices are known). The mode's is `scheme`, the browser's mode
 * (Auto), and the resolution's is `resolution`, the size that the player chose. */
export const videoValues = (
  theme: VideoTheme | null | undefined,
  scheme: PageMode,
  resolution: Resolution,
  initial: string | null | undefined,
): SettingValues => ({
  narrator: initial ?? "",
  captions: theme ? { on: theme.captions.on, size: theme.captions.size } : SETTINGS_DEFAULTS.captions,
  captionColors: theme?.captions.colors ?? SETTINGS_DEFAULTS.captionColors,
  captionWords: SETTINGS_DEFAULTS.captionWords,
  autoplay: SETTINGS_DEFAULTS.autoplay,
  speed: SETTINGS_DEFAULTS.speed,
  volume: SETTINGS_DEFAULTS.volume,
  mix: SETTINGS_DEFAULTS.mix,
  resolution,
  mode: scheme,
});

/** The value of a setting with the choice `choice`, where the video's value is `video`. */
export const valueOf = <T>(choice: Choice<T>, video: T): T => (choice._tag === "video" ? video : choice.value);

/** The value of `text` as JSON, or undefined when it is not JSON (#1024: a kept value that is not
 * valid). `parseJson` gives bad JSON as a `Left`; any other error goes up. */
function json(text: string): unknown {
  const parsed = parseJson(text);
  return parsed._tag === "Left" ? undefined : parsed.right;
}

/** The kept choice of `setting` of a video with the voices `voices`: the video's value when it has
 * no key, or when its kept value is not valid here (and then its key stays). */
export function readSetting<T>(store: SettingStore, setting: Setting<T>, voices: readonly string[]): Choice<T> {
  const text = store.getItem(setting.key);
  if (text == null) return VIDEO;
  const parsed = setting.parse(json(text), voices);
  return parsed.success ? viewer(parsed.data) : VIDEO;
}

/** The kept choice of each setting, for a video with the voices `voices`. */
export const readSettings = (store: SettingStore, voices: readonly string[]): Choices => ({
  narrator: readSetting(store, SETTINGS.narrator, voices),
  captions: readSetting(store, SETTINGS.captions, voices),
  captionColors: readSetting(store, SETTINGS.captionColors, voices),
  captionWords: readSetting(store, SETTINGS.captionWords, voices),
  autoplay: readSetting(store, SETTINGS.autoplay, voices),
  speed: readSetting(store, SETTINGS.speed, voices),
  volume: readSetting(store, SETTINGS.volume, voices),
  mix: readSetting(store, SETTINGS.mix, voices),
  resolution: readSetting(store, SETTINGS.resolution, voices),
  mode: readSetting(store, SETTINGS.mode, voices),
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
