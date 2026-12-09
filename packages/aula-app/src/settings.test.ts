import { voices } from "@beff/aula-core";
import { expect, test } from "vitest";

import { narrator, readSetting, type Setting, SETTINGS, type SettingStore, writeSetting } from "./settings.ts";

/** A store in memory, as `localStorage`. */
const memory = (entries: Record<string, string> = {}): SettingStore & { entries: Map<string, string> } => {
  const map = new Map(Object.entries(entries));
  return {
    entries: map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
};

/** The setting `name` read from a store with `text` at its key, and whether the key stays. */
const read = <T>(setting: Setting<T>, text: string): { value: T; kept: boolean } => {
  const store = memory({ [setting.key]: text });
  const value = readSetting(store, setting);
  return { value, kept: store.entries.has(setting.key) };
};

test("the narrator parser takes the valid shapes, and ignores the fields that it does not know", () => {
  expect(read(SETTINGS.narrator, '{"engine":"aula","voice":"aula"}')).toEqual({
    value: { engine: "aula", voice: "aula" },
    kept: true,
  });
  expect(read(SETTINGS.narrator, '{"engine":"phonon","voice":"hugh","speed":2}').value).toMatchObject({
    engine: "phonon",
    voice: "hugh",
  });
  // An engine or a voice that the player does not know parses: the page cannot run it.
  expect(read(SETTINGS.narrator, '{"engine":"kokoro","voice":"af"}').value).toEqual({ engine: "kokoro", voice: "af" });
});

test("the narrator parser rejects bad JSON, a wrong type and the old voice id form: the default, and the key goes", () => {
  for (const text of ["{bad", "42", '"phonon/hugh"', '{"engine":"phonon"}', '{"engine":1,"voice":"hugh"}'])
    expect({ text, ...read(SETTINGS.narrator, text) }).toEqual({ text, value: null, kept: false });
});

test("the captions parser takes the valid shapes, and ignores the fields that it does not know", () => {
  expect(read(SETTINGS.captions, '{"on":false,"size":"large"}')).toEqual({
    value: { on: false, size: "large" },
    kept: true,
  });
  expect(read(SETTINGS.captions, '{"on":true,"size":"small","color":"red"}').value).toMatchObject({
    on: true,
    size: "small",
  });
});

test("the captions parser rejects bad JSON, a wrong type and an unknown size: the default, and the key goes", () => {
  for (const text of ["{bad", "true", '{"on":"yes","size":"small"}', '{"on":true,"size":"huge"}', '{"size":"small"}'])
    expect({ text, ...read(SETTINGS.captions, text) }).toEqual({
      text,
      value: { on: true, size: "medium" },
      kept: false,
    });
});

test("a setting with no key is its default; a write keeps it, and the default removes the key", () => {
  const store = memory();
  expect(readSetting(store, SETTINGS.captions)).toEqual({ on: true, size: "medium" });
  writeSetting(store, SETTINGS.captions, { on: false, size: "medium" });
  expect(readSetting(store, SETTINGS.captions)).toEqual({ on: false, size: "medium" });
  writeSetting(store, SETTINGS.captions, { on: true, size: "medium" });
  expect(store.entries.size).toBe(0);
  writeSetting(store, SETTINGS.narrator, narrator.kept("phonon/hugh"));
  expect(store.getItem(SETTINGS.narrator.key)).toBe('{"engine":"phonon","voice":"hugh"}');
  writeSetting(store, SETTINGS.narrator, null);
  expect(store.entries.size).toBe(0);
});

test("an error of the storage goes up", () => {
  const store: SettingStore = {
    ...memory(),
    setItem: () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  };
  expect(() => writeSetting(store, SETTINGS.captions, { on: false, size: "large" })).toThrow("full");
});

test("each voice has a kept form that gives it back; an unknown engine or voice gives none", () => {
  for (const voice of voices) expect(narrator.voice(narrator.kept(voice))).toBe(voice);
  expect(narrator.kept("aula-voice")).toEqual({ engine: "aula", voice: "aula" });
  expect(narrator.voice({ engine: "phonon", voice: "nobody" })).toBeNull();
  expect(narrator.voice({ engine: "aula", voice: "other" })).toBeNull();
  expect(narrator.voice({ engine: "kokoro", voice: "hugh" })).toBeNull();
});
