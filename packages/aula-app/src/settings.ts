// The player's settings that the browser keeps (#1024): one key for each setting in the origin's
// `localStorage`, so a setting holds for each video of the site. The app reads each one once, before
// the first build, and writes it when the viewer changes it. A setting at its default has no key. A
// kept value that is not valid here (bad JSON, a shape that its Beff parser rejects, for example
// from a newer version, or a voice id that is not in `NARRATORS`) is ignored: the setting is its
// default, and the key stays, so a newer player still finds its value. An error of the storage goes
// up: nothing here catches it.

import { isVoice, type Voice } from "@beff/aula-core";

import { type KeptCaptions, type KeptCaptionWords, type KeptSpeed, Parsers, type Speed } from "./parsers.ts";

/** The browser's storage of the settings: the page's `localStorage`. */
export type SettingStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** A setting: its key, its default, and the parser of its kept value. */
export interface Setting<T> {
  key: string;
  default: T;
  parse(value: unknown): { success: true; data: T } | { success: false };
}

/** The narrator setting with an id of `NARRATORS`: a kept id that is not in the table is not valid
 * here (#1040). */
export type KeptNarrator = { _tag: "recommended" } | { _tag: "picked"; narrator: Voice };

/** The settings of the player.
 *
 * The kept shapes are a public contract: they stay in the browsers of viewers across versions. A
 * change never gives an old key a new meaning. A new field is optional, and its absence means the
 * old behaviour; a new shape gets a new key (for example `aula.captions.v2`), and the old key is
 * then not read. A value that this player cannot parse (a newer `_tag`, a newer shape) is ignored and
 * kept: its key changes only when the viewer changes that setting. */
export const SETTINGS = {
  narrator: {
    key: "aula.narrator",
    default: { _tag: "recommended" },
    parse: (value): ReturnType<Setting<KeptNarrator>["parse"]> => {
      const parsed = Parsers.NarratorSetting.safeParse(value);
      if (!parsed.success) return { success: false };
      const kept = parsed.data;
      if (kept._tag === "recommended") return { success: true, data: kept };
      const { narrator } = kept;
      return isVoice(narrator) ? { success: true, data: { _tag: "picked", narrator } } : { success: false };
    },
  } satisfies Setting<KeptNarrator>,
  captions: {
    key: "aula.captions",
    default: { on: true, size: "medium" },
    parse: (value) => Parsers.KeptCaptions.safeParse(value),
  } satisfies Setting<KeptCaptions>,
  captionWords: {
    key: "aula.captionWords",
    default: { on: false },
    parse: (value) => Parsers.KeptCaptionWords.safeParse(value),
  } satisfies Setting<KeptCaptionWords>,
  speed: {
    key: "aula.speed",
    default: { speed: 1 },
    parse: (value) => Parsers.KeptSpeed.safeParse(value),
  } satisfies Setting<KeptSpeed>,
};

/** The speeds of the player, in the order of the menu (#1151). */
export const SPEEDS: readonly Speed[] = [1, 1.25, 1.5, 1.75, 2];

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

/** The kept value of `setting`: its default when there is none, or when it is not valid here (and
 * then its key stays). */
export function readSetting<T>(store: SettingStore, setting: Setting<T>): T {
  const text = store.getItem(setting.key);
  if (text === null) return setting.default;
  const parsed = setting.parse(json(text));
  return parsed.success ? parsed.data : setting.default;
}

/** Keeps `value` for `setting`: at its default, the key goes. */
export function writeSetting<T>(store: SettingStore, setting: Setting<T>, value: T): void {
  const text = JSON.stringify(value);
  if (text === JSON.stringify(setting.default)) store.removeItem(setting.key);
  else store.setItem(setting.key, text);
}
