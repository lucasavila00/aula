// The player's settings that the browser keeps (#1024, #1158): one key for each setting in the
// origin's `localStorage`, so a setting holds for each video of the site. Every site of an origin
// (the site of each language, at `/aula/en/`, `/aula/pt-br/`, …) keeps its own settings (#1528): the
// app reads and writes them only through `siteStore`, which puts the path of the site's root before
// each key. Each setting is one of two
// choices (`Choice`): the video's value, with no key, or the viewer's value, with a key. The video's
// value comes from the theme of the video (`VideoTheme`); a setting with no field in the theme (the
// speed, the mark of the spoken word, the mix of the music) has its hard-wired default as the video's value. The app reads each key once, before the
// first build, and writes it when the viewer changes the setting: a pick keeps a key, and the reset
// ("Auto: the video's value") removes it. A kept value that is not valid here (bad JSON, a shape
// that its Beff parser rejects, for example from a newer version, or a voice id that is not a voice
// of the page: a voice of the site that speaks the language of the repository) is ignored: the setting is the video's value, and the key stays, so a newer player
// still finds its value. An error of the storage goes up: nothing here catches it.

import type { Mode, NarrationCatalog, NarrationLanguage, Theme } from "@beff/aula";
import type { MusicMix } from "aula-music";
import type { Pauses } from "aula-project";
import { uiStrings } from "./ui-catalog/index.ts";

import { parseJson, type CaptionColors, type CaptionSize } from "aula-engine";
import { type KeptCaptions, Parsers } from "./parsers.ts";

/** The browser's storage of the settings: the page's `localStorage`. */
export type SettingStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The key in the origin's `localStorage` of the setting key `key` on the site of the page whose
 * base URL is `baseURI`: the path of the site's root, then `key` (`/aula/en/aula.mode`). Two sites
 * of one origin never share a key (#1528). The splash script of the page writes this function's
 * source into the page (src/splash/markup.ts), so it names nothing outside its body. */
export function siteKey(baseURI: string, key: string): string {
  return new URL("./", baseURI).pathname + key;
}

/** `store` for the site of the page whose base URL is `baseURI` (`siteKey`): the one store of the
 * settings that the app uses. Take `baseURI` when the page opens, before the URL changes. */
export const siteStore = (store: SettingStore, baseURI: string): SettingStore => ({
  getItem: (key) => store.getItem(siteKey(baseURI, key)),
  setItem: (key, value) => store.setItem(siteKey(baseURI, key), value),
  removeItem: (key) => store.removeItem(siteKey(baseURI, key)),
});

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
  /** The choice of a kept value on a page whose voices are `voices` (`PageData.voices`): the
   * viewer's value, the video's value (a kept shape that says so, as `{ _tag: "recommended" }` of
   * the narrator), or not valid here. */
  parse(value: unknown, voices: readonly string[]): { success: true; data: Choice<T> } | { success: false };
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
  narrator: string;
  captions: KeptCaptions;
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
  narrator: string;
  /** The language of the narration of the video (#1429), when the theme gives it. */
  language?: NarrationLanguage | null | undefined;
  captions: Theme["captions"];
  pauses: Pauses;
  mode: Theme["mode"];
  page: Theme["page"];
  background: Theme["picture"]["background"];
}

/** The key of the player's Appearance setting (`siteKey`): `{ "mode": "dark" }` (#1214). */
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
 * kept: its key changes only when the viewer changes that setting. Each key is the key of the
 * setting on the page's site (`siteKey`): `aula.mode` is `/aula/en/aula.mode` on the site at
 * `/aula/en/`. The keys with no path before them (before #1528) are not read.
 *
 * - `aula.narrator`: `{ "_tag": "picked", "narrator": "phonon/hugh" }` (#1040). The id of a voice
 *   that is not a voice of the page (`PageData.voices`: a voice of another repository that `aula web`
 *   served at the same origin and path, of another language), is not valid here. `{ "_tag": "recommended" }` is the video's value.
 * - `aula.captions`: `{ "on": false, "size": "large" }`.
 * - `aula.captions.colors`: `{ "colors": "yellow-on-dark" }` (#1159).
 * - `aula.captions.position` is no longer read (#1356): a stored value is ignored, and the
 *   captions are always at the bottom.
 * - `aula.captionWords`: `{ "on": true }` (#1198).
 * - `aula.speed`: `{ "speed": 1.5 }` (#1151).
 * - `aula.pauses`: `{ "paragraphPauseSeconds": 2, "sentencePauseSeconds": 1 }` (#1115). A pause
 *   under 0 is not valid here.
 * - `aula.mix`: `MusicMix` of `aula-voice`, as the catalog's mix: `{ "levelDb": -12.6,
 *   "ducksDb": { "pulse": -14, "piano": -12, "pad": -11, "bass": -6 }, "cardDuckDb": -6,
 *   "holdSeconds": 4, "duckLeadSeconds": 1, "releaseDelaySeconds": 0.5, "duckReleaseSeconds": 5 }`
 *   (#1115). A time under 0 is not valid here.
 * - `aula.mode`: `{ "mode": "dark" }` (#1214). No key is Auto: the browser's mode. */
export const SETTINGS: { [K in SettingName]: Setting<SettingValues[K]> } = {
  narrator: {
    key: "aula.narrator",
    keep: (narrator) => ({ _tag: "picked", narrator }),
    parse: (value, voices) => {
      const parsed = Parsers.NarratorSetting.safeParse(value);
      if (!parsed.success) return { success: false };
      const kept = parsed.data;
      if (kept._tag === "recommended") return { success: true, data: VIDEO };
      const { narrator } = kept;
      return voices.includes(narrator) ? { success: true, data: viewer(narrator) } : { success: false };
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
      return parsed.success ? { success: true, data: viewer(parsed.data.colors) } : { success: false };
    },
  },
  captionWords: {
    key: "aula.captionWords",
    keep: (on) => ({ on }),
    parse: (value) => {
      const parsed = Parsers.KeptCaptionWords.safeParse(value);
      return parsed.success ? { success: true, data: viewer(parsed.data.on) } : { success: false };
    },
  },
  speed: {
    key: "aula.speed",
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
    keep: (pauses) => pauses,
    parse: times(Parsers.KeptPauses),
  },
  mix: {
    key: "aula.mix",
    keep: (mix) => mix,
    parse: times(Parsers.KeptMix),
  },
  mode: {
    key: MODE_KEY,
    keep: (mode) => ({ mode }),
    parse: (value) => {
      const parsed = Parsers.KeptMode.safeParse(value);
      return parsed.success ? { success: true, data: viewer(parsed.data.mode) } : { success: false };
    },
  },
};

/** The default of each setting that does not come from the catalog. */
export const SETTINGS_DEFAULTS = {
  captions: { on: true, size: "medium" },
  captionColors: "white-on-dark",
  captionWords: false,
  speed: 1,
  pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
  mode: "light",
} satisfies Pick<SettingValues, "captions" | "captionColors" | "captionWords" | "speed" | "pauses" | "mode">;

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
  setting?: SettingName | null | undefined;
  note?: string | null | undefined;
}

/** The English text of the app (ui-catalog of aula-video, #1459): the labels and notes of
 * the menu tables below are its entries, so no UI literal lives here; each panel shows the entry
 * of its own language (pages/settings.tsx). */
const EN = uiStrings("en");

/** The rows of the settings menu, in the order of each panel: the main panel has the rows that a
 * viewer uses, and the Advanced panel has the others (#1245). A row with a setting shows the
 * value of the setting, and opens its submenu (or, for the narrator, its dialog). */
export const MENU_ROWS = {
  captions: {
    label: EN.menu.rows.captions,
    panel: "main",
    setting: "captions",
    note: EN.menu.notes.captions,
  },
  narrator: { label: EN.menu.rows.narrator, panel: "main", setting: "narrator" },
  speed: {
    label: EN.menu.rows.speed,
    panel: "main",
    setting: "speed",
    note: EN.menu.notes.speed,
  },
  advanced: {
    label: EN.menu.rows.advanced,
    panel: "main",
    note: EN.menu.notes.advanced,
  },
  words: {
    label: EN.menu.rows.words,
    panel: "advanced",
    setting: "captionWords",
    note: EN.menu.notes.words,
  },
  colors: {
    label: EN.menu.rows.colors,
    panel: "advanced",
    setting: "captionColors",
    note: EN.menu.notes.colors,
  },
  pauses: {
    label: EN.menu.rows.pauses,
    panel: "advanced",
    setting: "pauses",
    note: EN.menu.notes.pauses,
  },
  mix: {
    label: EN.menu.rows.mix,
    panel: "advanced",
    setting: "mix",
    note: EN.menu.notes.mix,
  },
  mode: {
    label: EN.menu.rows.mode,
    panel: "advanced",
    setting: "mode",
    note: EN.menu.notes.mode,
  },
} as const satisfies Record<string, MenuRow>;

/** The id of a row of the settings menu. */
export type MenuRowId = keyof typeof MENU_ROWS;

/** The options of each setting that the menu shows as radio items: the captions have two groups
 * (Show and Size), and each other setting has one, labelled as its row. */
export const MENU_OPTIONS = {
  captions: [
    {
      label: EN.menu.groups.show,
      options: [
        { id: "show:off", value: false, label: EN.menu.options["show:off"] },
        { id: "show:on", value: true, label: EN.menu.options["show:on"] },
      ],
    },
    {
      label: EN.menu.groups.size,
      options: [
        { id: "size:small", value: "small", label: EN.menu.options["size:small"] },
        { id: "size:medium", value: "medium", label: EN.menu.options["size:medium"] },
        { id: "size:large", value: "large", label: EN.menu.options["size:large"] },
      ],
    },
  ],
  colors: [
    {
      label: MENU_ROWS.colors.label,
      options: [
        { id: "colors:white-on-dark", value: "white-on-dark", label: EN.menu.options["colors:white-on-dark"] },
        { id: "colors:yellow-on-dark", value: "yellow-on-dark", label: EN.menu.options["colors:yellow-on-dark"] },
      ],
    },
  ],
  words: [
    {
      label: MENU_ROWS.words.label,
      options: [
        { id: "words:off", value: false, label: EN.menu.options["words:off"] },
        { id: "words:on", value: true, label: EN.menu.options["words:on"] },
      ],
    },
  ],
  speed: [{ label: MENU_ROWS.speed.label, options: SPEED_OPTIONS }],
  mode: [
    {
      label: MENU_ROWS.mode.label,
      options: [
        { id: "mode:light", value: "light", label: EN.menu.options["mode:light"] },
        { id: "mode:dark", value: "dark", label: EN.menu.options["mode:dark"] },
      ],
    },
  ],
} as const satisfies {
  captions: readonly [MenuGroup<boolean>, MenuGroup<CaptionSize>];
  colors: readonly [MenuGroup<CaptionColors>];
  words: readonly [MenuGroup<boolean>];
  speed: readonly [MenuGroup<Speed>];
  mode: readonly [MenuGroup<Mode>];
};

/** The place of the mix before the page reads the catalog: no setting reads it, and the catalog's
 * event gives the video its mix. */
const NO_MIX: MusicMix = {
  levelDb: 0,
  ducksDb: { pulse: 0, piano: 0, pad: 0, bass: 0 },
  cardDuckDb: 0,
  holdSeconds: 0,
  duckLeadSeconds: 0,
  releaseDelaySeconds: 0,
  duckReleaseSeconds: 0,
};

/** The voice of aula-cloud (ADR 32): its build makes the cues, and its host adds the voice to the
 * page (`hostVoices` of src/page-data.ts). */
export const CLOUD_VOICE = "cloud/voice";

/** The voice that "Use recommended" gives on a page whose voices are `voices`, for a video that
 * recommends `narrator`: `cloud/voice` on aula-cloud (its build made the cues, so the page
 * downloads no voice model), else `narrator`. */
export const recommendedVoice = (narrator: string, voices: readonly string[]): string =>
  voices.includes(CLOUD_VOICE) ? CLOUD_VOICE : narrator;

/** The video's value of each setting on a page whose voices are `voices`: the field of `theme`,
 * the catalog's default (`narrator` and `mix`) or the default of the setting (the captures, and
 * each setting before the build loads the video). The narrator is `recommendedVoice` of it. The
 * mode's is `scheme`, the browser's mode (Auto). */
export const videoValues = (
  theme: VideoTheme | null | undefined,
  scheme: Mode,
  catalog: NarrationCatalog | null | undefined,
  voices: readonly string[],
): SettingValues => ({
  narrator: recommendedVoice(theme?.narrator ?? catalog?.defaultVoice ?? "", voices),
  captions: theme ? { on: theme.captions.on, size: theme.captions.size } : SETTINGS_DEFAULTS.captions,
  captionColors: theme?.captions.colors ?? SETTINGS_DEFAULTS.captionColors,
  captionWords: SETTINGS_DEFAULTS.captionWords,
  speed: SETTINGS_DEFAULTS.speed,
  pauses: theme?.pauses ?? SETTINGS_DEFAULTS.pauses,
  mix: catalog?.mix ?? NO_MIX,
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

/** The kept choice of `setting` on a page whose voices are `voices`: the video's value when it has
 * no key, or when its kept value is not valid here (and then its key stays). */
export function readSetting<T>(store: SettingStore, setting: Setting<T>, voices: readonly string[]): Choice<T> {
  const text = store.getItem(setting.key);
  if (text == null) return VIDEO;
  const parsed = setting.parse(json(text), voices);
  return parsed.success ? parsed.data : VIDEO;
}

/** The kept choice of each setting on a page whose voices are `voices`. */
export const readSettings = (store: SettingStore, voices: readonly string[]): Choices => ({
  narrator: readSetting(store, SETTINGS.narrator, voices),
  captions: readSetting(store, SETTINGS.captions, voices),
  captionColors: readSetting(store, SETTINGS.captionColors, voices),
  captionWords: readSetting(store, SETTINGS.captionWords, voices),
  speed: readSetting(store, SETTINGS.speed, voices),
  pauses: readSetting(store, SETTINGS.pauses, voices),
  mix: readSetting(store, SETTINGS.mix, voices),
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
