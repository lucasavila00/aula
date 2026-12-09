import { voices } from "@beff/aula-core";
import { expect, test } from "vitest";

import {
  asNarrator,
  narratorSetting,
  readSetting,
  type Setting,
  SETTINGS,
  type SettingStore,
  writeSetting,
} from "./settings.ts";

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
  expect(read(SETTINGS.narrator, '{"_tag":"recommended"}')).toEqual({ value: { _tag: "recommended" }, kept: true });
  expect(read(SETTINGS.narrator, '{"_tag":"picked","engine":"aula","language":"en-gb","voice":"aula"}')).toEqual({
    value: { _tag: "picked", engine: "aula", language: "en-gb", voice: "aula" },
    kept: true,
  });
  expect(
    read(SETTINGS.narrator, '{"_tag":"picked","engine":"phonon","language":"en-gb","voice":"hugh","speed":2}').value,
  ).toMatchObject({
    _tag: "picked",
    engine: "phonon",
    voice: "hugh",
  });
  // An engine or a voice that the player does not know parses: the page cannot run it.
  expect(read(SETTINGS.narrator, '{"_tag":"picked","engine":"kokoro","language":"en-us","voice":"af"}').value).toEqual({
    _tag: "picked",
    engine: "kokoro",
    language: "en-us",
    voice: "af",
  });
});

test("a narrator value that does not parse here is the default, and its key stays", () => {
  for (const text of [
    "{bad",
    "42",
    '"phonon/hugh"',
    '{"engine":"phonon","voice":"hugh"}',
    '{"_tag":"picked","engine":"phonon","voice":"hugh"}',
    '{"_tag":"picked","engine":1,"voice":"hugh"}',
    // A `_tag` of a newer version.
    '{"_tag":"mixed","voices":["hugh"]}',
  ])
    expect({ text, ...read(SETTINGS.narrator, text) }).toEqual({ text, value: { _tag: "recommended" }, kept: true });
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

test("a captions value that does not parse here is the default, and its key stays", () => {
  for (const text of ["{bad", "true", '{"on":"yes","size":"small"}', '{"on":true,"size":"huge"}', '{"size":"small"}'])
    expect({ text, ...read(SETTINGS.captions, text) }).toEqual({
      text,
      value: { on: true, size: "medium" },
      kept: true,
    });
});

test("a setting with no key is its default; a write keeps it, and the default removes the key", () => {
  const store = memory();
  expect(readSetting(store, SETTINGS.captions)).toEqual({ on: true, size: "medium" });
  writeSetting(store, SETTINGS.captions, { on: false, size: "medium" });
  expect(readSetting(store, SETTINGS.captions)).toEqual({ on: false, size: "medium" });
  writeSetting(store, SETTINGS.captions, { on: true, size: "medium" });
  expect(store.entries.size).toBe(0);
  writeSetting(store, SETTINGS.narrator, narratorSetting("phonon/hugh"));
  expect(store.getItem(SETTINGS.narrator.key)).toBe(
    '{"_tag":"picked","engine":"phonon","language":"en-gb","voice":"hugh"}',
  );
  writeSetting(store, SETTINGS.narrator, narratorSetting(null));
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

test("each voice has a narrator setting that gives it back; an unknown engine or voice gives null", () => {
  for (const voice of voices) {
    const setting = narratorSetting(voice);
    expect(setting._tag === "picked" && asNarrator(setting.engine, setting.language, setting.voice)).toBe(voice);
  }
  expect(narratorSetting(null)).toEqual({ _tag: "recommended" });
  expect(narratorSetting("aula-voice")).toEqual({ _tag: "picked", engine: "aula", language: "en-gb", voice: "aula" });
  expect(narratorSetting("phonon/zoey")).toMatchObject({ language: "en-us", voice: "zoey" });
  expect(asNarrator("phonon", "en-gb", "nobody")).toBeNull();
  expect(asNarrator("phonon", "en-us", "hugh")).toBeNull();
  expect(asNarrator("aula", "en-gb", "other")).toBeNull();
  expect(asNarrator("kokoro", "en-gb", "hugh")).toBeNull();
});
