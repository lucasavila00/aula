// The player's settings that the browser keeps (#1024): one key for each setting in the origin's
// `localStorage`, so a setting holds for each video of the site. The app reads each one once, before
// the first build, and writes it when the viewer changes it. A setting at its default has no key. A
// kept value that is not valid here (bad JSON, or a shape that its Beff parser rejects, for example
// from a newer version) is ignored: the setting is its default, and the key stays, so a newer player
// still finds its value. An error of the storage goes up: nothing here catches it.

import { type Voice, voices } from "@beff/aula-core";

import { type PickedNarrator, type KeptCaptions, type NarratorSetting, Parsers } from "./parsers.ts";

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
 * then not read. A value that this player cannot parse (a newer `_tag`, a newer shape) is ignored and
 * kept: its key changes only when the viewer changes that setting. */
export const SETTINGS = {
  narrator: {
    key: "aula.narrator",
    default: { _tag: "recommended" },
    parse: (value) => Parsers.NarratorSetting.safeParse(value),
  } satisfies Setting<NarratorSetting>,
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

/** The narrator setting of the player's setting of the voice (`VoiceChoice.picked`, where null is
 * "Use recommended"), and back: the voice that a picked narrator names, or undefined when this
 * player does not know its engine or its voice. */
export const narrator = {
  setting(picked: Voice | null): NarratorSetting {
    if (picked === null) return { _tag: "recommended" };
    return picked === "aula-voice"
      ? { _tag: "picked", engine: "aula", voice: "aula" }
      : { _tag: "picked", engine: "phonon", voice: picked.slice("phonon/".length) };
  },
  voice(picked: PickedNarrator): Voice | undefined {
    if (picked.engine === "aula") return picked.voice === "aula" ? "aula-voice" : undefined;
    if (picked.engine === "phonon") return voices.find((voice) => voice === `phonon/${picked.voice}`);
    return undefined;
  },
};
