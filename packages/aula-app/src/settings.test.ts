import { voices } from "@beff/aula-core";
import { expect, test } from "vitest";

import { readSetting, type Setting, SETTINGS, type SettingStore, SPEEDS, writeSetting } from "./settings.ts";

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

test("the narrator parser takes each id of NARRATORS, and ignores the fields that it does not know", () => {
  expect(read(SETTINGS.narrator, '{"_tag":"recommended"}')).toEqual({ value: { _tag: "recommended" }, kept: true });
  for (const narrator of voices)
    expect(read(SETTINGS.narrator, JSON.stringify({ _tag: "picked", narrator }))).toEqual({
      value: { _tag: "picked", narrator },
      kept: true,
    });
  expect(read(SETTINGS.narrator, '{"_tag":"picked","narrator":"phonon/hugh","speed":2}').value).toEqual({
    _tag: "picked",
    narrator: "phonon/hugh",
  });
});

test("a narrator value that does not parse here, or an id that is not in NARRATORS, is the default, and its key stays", () => {
  for (const text of [
    "{bad",
    "42",
    '"phonon/hugh"',
    '{"narrator":"phonon/hugh"}',
    '{"_tag":"picked"}',
    '{"_tag":"picked","narrator":1}',
    // An id that this player does not know: a voice of a newer version.
    '{"_tag":"picked","narrator":"phonon/nobody"}',
    '{"_tag":"picked","narrator":"kokoro/af"}',
    // The shape of #1024 before #1040.
    '{"_tag":"picked","engine":"phonon","language":"en-gb","voice":"hugh"}',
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

test("the speed parser takes each speed of the menu, and nothing else; a value that does not parse is the default, and its key stays", () => {
  for (const speed of SPEEDS)
    expect(read(SETTINGS.speed, JSON.stringify({ speed }))).toEqual({ value: { speed }, kept: true });
  for (const text of ["{bad", "1.5", '{"speed":3}', '{"speed":"2"}', '{"speed":0.5}', "{}"])
    expect({ text, ...read(SETTINGS.speed, text) }).toEqual({ text, value: { speed: 1 }, kept: true });
});

test("a setting with no key is its default; a write keeps it, and the default removes the key", () => {
  const store = memory();
  expect(readSetting(store, SETTINGS.captions)).toEqual({ on: true, size: "medium" });
  writeSetting(store, SETTINGS.captions, { on: false, size: "medium" });
  expect(readSetting(store, SETTINGS.captions)).toEqual({ on: false, size: "medium" });
  writeSetting(store, SETTINGS.captions, { on: true, size: "medium" });
  expect(store.entries.size).toBe(0);
  writeSetting(store, SETTINGS.narrator, { _tag: "picked", narrator: "phonon/hugh" });
  expect(store.getItem(SETTINGS.narrator.key)).toBe('{"_tag":"picked","narrator":"phonon/hugh"}');
  writeSetting(store, SETTINGS.narrator, { _tag: "recommended" });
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
