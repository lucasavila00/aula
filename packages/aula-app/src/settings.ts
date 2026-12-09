// The player's settings that the browser keeps (#1024): one key for each setting in the origin's
// `localStorage`, so a setting holds for each video of the site. The app reads each one once, before
// the first build, and writes it at each change. A setting at its default has no key. A kept value
// that is not valid (bad JSON, or a shape that its Beff parser rejects) is removed, and the setting
// is its default. An error of the storage goes up: nothing here catches it.

import { type Voice, voices } from "@beff/aula-core";

import { type KeptCaptions, type KeptNarrator, Parsers } from "./parsers.ts";

/** The browser's storage of the settings: the page's `localStorage`. */
export type SettingStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** A setting: its key, its default, and the parser of its kept value. */
export interface Setting<T> {
  key: string;
  default: T;
  parse(value: unknown): { success: true; data: T } | { success: false };
}

/** The settings of the player.
 *
 * The kept shapes are a public contract: they stay in the browsers of viewers across versions. A
 * change never gives an old key a new meaning. A new field is optional, and its absence means the
 * old behaviour; a new shape gets a new key (for example `aula.captions.v2`), and the old key is
 * then not read. */
export const SETTINGS = {
  /** The voice: null is "Use recommended". */
  narrator: {
    key: "aula.narrator",
    default: null,
    parse: (value) => Parsers.KeptNarrator.safeParse(value),
  } satisfies Setting<KeptNarrator | null>,
  captions: {
    key: "aula.captions",
    default: { on: true, size: "medium" },
    parse: (value) => Parsers.KeptCaptions.safeParse(value),
  } satisfies Setting<KeptCaptions>,
};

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

/** The kept value of `setting`: its default when there is none, or when it is not valid (and then
 * its key goes). */
export function readSetting<T>(store: SettingStore, setting: Setting<T>): T {
  const text = store.getItem(setting.key);
  if (text === null) return setting.default;
  const parsed = setting.parse(json(text));
  if (parsed.success) return parsed.data;
  store.removeItem(setting.key);
  return setting.default;
}

/** Keeps `value` for `setting`: at its default, the key goes. */
export function writeSetting<T>(store: SettingStore, setting: Setting<T>, value: T): void {
  const text = JSON.stringify(value);
  if (text === JSON.stringify(setting.default)) store.removeItem(setting.key);
  else store.setItem(setting.key, text);
}

/** The kept form of a voice, and back: the voice of a kept narrator, or null when the engine or the
 * voice is not one that this player knows. */
export const narrator = {
  kept(voice: Voice): KeptNarrator {
    return voice === "aula-voice"
      ? { engine: "aula", voice: "aula" }
      : { engine: "phonon", voice: voice.slice("phonon/".length) };
  },
  voice(kept: KeptNarrator): Voice | null {
    if (kept.engine === "aula") return kept.voice === "aula" ? "aula-voice" : null;
    if (kept.engine === "phonon") return voices.find((voice) => voice === `phonon/${kept.voice}`) ?? null;
    return null;
  },
};
