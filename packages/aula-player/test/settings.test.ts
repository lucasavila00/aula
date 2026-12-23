import type { NarrationLanguage } from "@beff/aula";
import { expect, test } from "vitest";

import { CATALOG, pageVoices } from "./fixtures/catalog.ts";

import {
  type Choice,
  type Choices,
  keepChoice,
  readSetting,
  readSettings,
  type Setting,
  SETTINGS,
  type SettingStore,
  SPEEDS,
  VIDEO,
  valueOf,
  videoValues,
  viewer,
  writeSetting,
} from "../src/settings.ts";

/** Each narration language. */
const LANGUAGES = CATALOG.languages.map((row) => row.language);
const MIX = CATALOG.mix;

/** A store in memory, as `localStorage`. */
const memory = (entries: Record<string, string>): SettingStore & { entries: Map<string, string> } => {
  const map = new Map(Object.entries(entries));
  return {
    entries: map,
    getItem: (key) => {
      const value = map.get(key);
      return value == null ? null : value;
    },
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
};

/** The setting `name` read on a repository in `language` from a store with `text` at its key, and
 * whether the key stays. */
const readIn = <T>(
  setting: Setting<T>,
  text: string,
  language: NarrationLanguage,
): { value: Choice<T>; kept: boolean } => {
  const store = memory({ [setting.key]: text });
  const value = readSetting(store, setting, pageVoices(language));
  return { value, kept: store.entries.has(setting.key) };
};

/** `readIn` on an English repository. */
const read = <T>(setting: Setting<T>, text: string): { value: Choice<T>; kept: boolean } => readIn(setting, text, "en");

test("the narrator parser takes each voice of the site in the language of the repository (PageData.voices), and ignores the fields that it does not know; 'recommended' is the video's value", () => {
  expect(read(SETTINGS.narrator, '{"_tag":"recommended"}')).toEqual({ value: VIDEO, kept: true });
  for (const language of LANGUAGES)
    for (const narrator of pageVoices(language))
      expect(readIn(SETTINGS.narrator, JSON.stringify({ _tag: "picked", narrator }), language)).toEqual({
        value: viewer(narrator),
        kept: true,
      });
  expect(read(SETTINGS.narrator, '{"_tag":"picked","narrator":"phonon/hugh","speed":2}').value).toEqual(
    viewer("phonon/hugh"),
  );
});

test("a narrator value that does not parse here, or an id that is not a voice of the catalog, is the video's value, and its key stays", () => {
  for (const text of [
    "{bad",
    "42",
    '"phonon/hugh"',
    '{"narrator":"phonon/hugh"}',
    '{"_tag":"picked"}',
    '{"_tag":"picked","narrator":1}',
    // An id that this player does not know: a voice of a newer version, or a retired id.
    '{"_tag":"picked","narrator":"phonon/nobody"}',
    '{"_tag":"picked","narrator":"aula/retired"}',
    '{"_tag":"picked","narrator":"kokoro/af"}',
    // A `_tag` of a newer version.
    '{"_tag":"mixed","voices":["hugh"]}',
  ])
    expect({ text, ...read(SETTINGS.narrator, text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("a kept voice that does not speak the language of the repository is the video's value, and its key stays (#1528)", () => {
  // The site of another language on the same origin kept it.
  for (const language of LANGUAGES)
    for (const narrator of CATALOG.voices.map((voice) => voice.id).filter((id) => !pageVoices(language).includes(id))) {
      const text = JSON.stringify({ _tag: "picked", narrator });
      expect({ language, ...readIn(SETTINGS.narrator, text, language) }).toEqual({
        language,
        value: VIDEO,
        kept: true,
      });
    }
});

test("each setting has one key on every site of the origin, and a page of another language ignores the kept voice and keeps it (#2794)", () => {
  const origin = memory({});
  const picked: Choices = {
    narrator: viewer("aula/george"),
    captions: viewer({ on: false, size: "large" }),
    captionColors: viewer("yellow-on-dark"),
    captionWords: viewer(true),
    speed: viewer(1.5),
    volume: viewer({ level: 0.5, muted: true }),
    pauses: viewer({ paragraphPauseSeconds: 1, sentencePauseSeconds: 0.5 }),
    mix: viewer({ ...MIX, underVoiceLu: 30 }),
    mode: viewer("dark"),
  };
  keepChoice(origin, "narrator", picked.narrator);
  keepChoice(origin, "captions", picked.captions);
  keepChoice(origin, "captionColors", picked.captionColors);
  keepChoice(origin, "captionWords", picked.captionWords);
  keepChoice(origin, "speed", picked.speed);
  keepChoice(origin, "volume", picked.volume);
  keepChoice(origin, "pauses", picked.pauses);
  keepChoice(origin, "mix", picked.mix);
  keepChoice(origin, "mode", picked.mode);
  expect(readSettings(origin, pageVoices("en"))).toEqual(picked);
  expect([...origin.entries.keys()].toSorted()).toEqual(
    Object.values(SETTINGS)
      .map((setting) => setting.key)
      .toSorted(),
  );
  expect(origin.getItem("aula.speed")).toBe('{"speed":1.5}');
  expect(readSettings(origin, pageVoices("pt-br"))).toEqual({ ...picked, narrator: VIDEO });
  expect(readSettings(origin, pageVoices("en")).narrator).toEqual(picked.narrator);
  // The reset removes the key.
  keepChoice(origin, "speed", VIDEO);
  expect(origin.getItem("aula.speed")).toBeNull();
});

test("the captions parser takes the valid shapes, and ignores the fields that it does not know", () => {
  expect(read(SETTINGS.captions, '{"on":false,"size":"large"}')).toEqual({
    value: viewer({ on: false, size: "large" }),
    kept: true,
  });
  expect(read(SETTINGS.captions, '{"on":true,"size":"small","color":"red"}').value).toMatchObject({
    _tag: "viewer",
    value: { on: true, size: "small" },
  });
});

test("a captions value that does not parse here is the video's value, and its key stays", () => {
  for (const text of ["{bad", "true", '{"on":"yes","size":"small"}', '{"on":true,"size":"huge"}', '{"size":"small"}'])
    expect({ text, ...read(SETTINGS.captions, text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the caption colours parser takes each value of the menu; a value that does not parse is the video's value, and its key stays (#1159)", () => {
  expect(read(SETTINGS.captionColors, '{"colors":"yellow-on-dark"}')).toEqual({
    value: viewer("yellow-on-dark"),
    kept: true,
  });
  for (const text of ['{"colors":"#FFFF00"}', '{"colors":"black-on-white"}', '{"color":"yellow-on-dark"}'])
    expect({ text, ...read(SETTINGS.captionColors, text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the speed parser takes each speed of the menu, and nothing else; a value that does not parse is the video's value, and its key stays", () => {
  for (const speed of SPEEDS)
    expect(read(SETTINGS.speed, JSON.stringify({ speed }))).toEqual({ value: viewer(speed), kept: true });
  for (const text of ["{bad", "1.5", '{"speed":3}', '{"speed":"2"}', '{"speed":0.5}', "{}"])
    expect({ text, ...read(SETTINGS.speed, text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the volume parser takes a level from 0 to 1 and the mute; another value is the video's value, and its key stays", () => {
  for (const volume of [
    { level: 0, muted: false },
    { level: 1, muted: true },
  ])
    expect(read(SETTINGS.volume, JSON.stringify(volume))).toEqual({ value: viewer(volume), kept: true });
  for (const text of ["{bad", "0.5", '{"level":0.5}', '{"level":1.5,"muted":false}', '{"level":-1,"muted":false}'])
    expect({ text, ...read(SETTINGS.volume, text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the pauses and the mix parsers take their shapes, and ignore the fields that they do not know", () => {
  expect(read(SETTINGS.pauses, '{"paragraphPauseSeconds":0.5,"sentencePauseSeconds":0}')).toEqual({
    value: viewer({ paragraphPauseSeconds: 0.5, sentencePauseSeconds: 0 }),
    kept: true,
  });
  const loud = { ...MIX, underVoiceLu: 18, ducksDb: { ...MIX.ducksDb, bass: 0 } };
  expect(read(SETTINGS.mix, JSON.stringify({ ...loud, reverb: 1 })).value).toEqual(viewer(loud));
  // The video's value of the mix is the catalog's mix.
  expect(videoValues(null, "light", CATALOG, null).mix).toEqual(MIX);
});

test("the mode parser takes light and dark; a value that does not parse is Auto, and its key stays", () => {
  expect(read(SETTINGS.mode, '{"mode":"dark"}')).toEqual({ value: viewer("dark"), kept: true });
  expect(read(SETTINGS.mode, '{"mode":"light","contrast":"high"}').value).toEqual(viewer("light"));
  for (const text of ["{bad", '"dark"', '{"mode":"auto"}', '{"mode":"sepia"}', "{}"])
    expect({ text, ...read(SETTINGS.mode, text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("a pauses or mix value that does not parse here, or with a pause or a time under 0, is the video's value, and its key stays", () => {
  for (const text of [
    "{bad",
    "2",
    '{"paragraphPauseSeconds":2}',
    '{"paragraphPauseSeconds":"2","sentencePauseSeconds":1}',
    '{"paragraphPauseSeconds":-1,"sentencePauseSeconds":1}',
  ])
    expect({ text, ...read(SETTINGS.pauses, text) }).toEqual({ text, value: VIDEO, kept: true });
  const { ducksDb: _ducks, ...flat } = MIX;
  for (const text of [
    "{bad",
    JSON.stringify(flat),
    JSON.stringify({ ...MIX, ducksDb: { pulse: -14 } }),
    JSON.stringify({ ...MIX, holdSeconds: -1 }),
    JSON.stringify({ ...MIX, underVoiceLu: -1 }),
    JSON.stringify({ ...MIX, underVoiceLu: null }),
  ])
    expect({ text, ...read(SETTINGS.mix, text) }).toEqual({ text, value: VIDEO, kept: true });
  // A duck under 0 dB is a value of the mix.
  expect(read(SETTINGS.mix, JSON.stringify({ ...MIX, cardDuckDb: -40 })).value).toEqual(
    viewer({ ...MIX, cardDuckDb: -40 }),
  );
});

test("a setting with no key is the video's value; a pick keeps the viewer's value, even the video's own; the reset removes the key", () => {
  const store = memory({});
  expect(readSettings(store, pageVoices("en"))).toEqual({
    narrator: VIDEO,
    captions: VIDEO,
    captionColors: VIDEO,
    captionWords: VIDEO,
    speed: VIDEO,
    volume: VIDEO,
    pauses: VIDEO,
    mix: VIDEO,
    mode: VIDEO,
  });
  writeSetting(store, SETTINGS.captions, viewer({ on: false, size: "medium" }));
  expect(store.getItem(SETTINGS.captions.key)).toBe('{"on":false,"size":"medium"}');
  expect(readSetting(store, SETTINGS.captions, pageVoices("en"))).toEqual(viewer({ on: false, size: "medium" }));
  // The viewer's value that is the default is still the viewer's: it holds for a video whose
  // theme gives another value.
  writeSetting(store, SETTINGS.captions, viewer({ on: true, size: "medium" }));
  expect(readSetting(store, SETTINGS.captions, pageVoices("en"))).toEqual(viewer({ on: true, size: "medium" }));
  writeSetting(store, SETTINGS.captions, VIDEO);
  expect(store.entries.has(SETTINGS.captions.key)).toBe(false);
  writeSetting(store, SETTINGS.speed, viewer(1));
  expect(store.getItem(SETTINGS.speed.key)).toBe('{"speed":1}');
  writeSetting(store, SETTINGS.narrator, viewer("phonon/hugh"));
  expect(store.getItem(SETTINGS.narrator.key)).toBe('{"_tag":"picked","narrator":"phonon/hugh"}');
  writeSetting(store, SETTINGS.captionWords, viewer(true));
  expect(store.getItem(SETTINGS.captionWords.key)).toBe('{"on":true}');
  writeSetting(store, SETTINGS.mode, viewer("dark"));
  expect(store.getItem(SETTINGS.mode.key)).toBe('{"mode":"dark"}');
  writeSetting(store, SETTINGS.captionColors, viewer("yellow-on-dark"));
  expect(store.getItem("aula.captions.colors")).toBe('{"colors":"yellow-on-dark"}');
  expect(readSettings(store, pageVoices("en"))).toEqual({
    narrator: viewer("phonon/hugh"),
    captions: VIDEO,
    captionColors: viewer("yellow-on-dark"),
    captionWords: viewer(true),
    speed: viewer(1),
    volume: VIDEO,
    pauses: VIDEO,
    mix: VIDEO,
    mode: viewer("dark"),
  });
  // The pauses and the mix keep their value as it is.
  writeSetting(store, SETTINGS.pauses, viewer({ paragraphPauseSeconds: 1, sentencePauseSeconds: 0.5 }));
  expect(store.getItem(SETTINGS.pauses.key)).toBe('{"paragraphPauseSeconds":1,"sentencePauseSeconds":0.5}');
  writeSetting(store, SETTINGS.mix, viewer({ ...MIX, underVoiceLu: 30 }));
  expect(readSetting(store, SETTINGS.mix, pageVoices("en"))).toEqual(viewer({ ...MIX, underVoiceLu: 30 }));
  writeSetting(store, SETTINGS.pauses, VIDEO);
  writeSetting(store, SETTINGS.mix, VIDEO);
  writeSetting(store, SETTINGS.narrator, VIDEO);
  writeSetting(store, SETTINGS.captionWords, VIDEO);
  writeSetting(store, SETTINGS.speed, VIDEO);
  writeSetting(store, SETTINGS.mode, VIDEO);
  writeSetting(store, SETTINGS.captionColors, VIDEO);
  expect(store.entries.size).toBe(0);
});

test("the video's value comes from the theme of the video: its narrator, its captions (with their colours) and its pauses; the speed, the volume, the mark of the spoken word and the mix, with no field in the theme, are their defaults; the mode's is the browser's mode", () => {
  const pauses = { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 };
  expect(videoValues(null, "light", CATALOG, null)).toEqual({
    narrator: "aula/george",
    captions: { on: true, size: "medium" },
    captionColors: "white-on-dark",
    captionWords: false,
    speed: 1,
    volume: { level: 1, muted: false },
    pauses,
    mix: MIX,
    mode: "light",
  });
  expect(videoValues(null, "light", CATALOG, null, "pt-br").narrator).toBe("aula/dora-pt");
  expect(videoValues(null, "light", CATALOG, null, "es").narrator).toBe("aula/dora-es");
  const slow = { paragraphPauseSeconds: 3, sentencePauseSeconds: 0.5 };
  const theme = {
    narrator: "phonon/maeve",
    captions: { on: false, size: "large", colors: "yellow-on-dark" },
    pauses: slow,
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#0F1318",
  } as const;
  expect(videoValues(theme, "dark", CATALOG, null)).toEqual({
    narrator: "phonon/maeve",
    captions: { on: false, size: "large" },
    captionColors: "yellow-on-dark",
    captionWords: false,
    speed: 1,
    volume: { level: 1, muted: false },
    pauses: slow,
    mix: MIX,
    mode: "dark",
  });
  // The value of a setting: the viewer's value, else the video's value.
  expect(valueOf(VIDEO, videoValues(theme, "dark", CATALOG, null).captions)).toEqual({ on: false, size: "large" });
  expect(valueOf(viewer({ on: true, size: "small" }), videoValues(theme, "dark", CATALOG, null).captions)).toEqual({
    on: true,
    size: "small",
  });
});

test("an error of the storage goes up", () => {
  const store: SettingStore = {
    ...memory({}),
    setItem: () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  };
  expect(() => writeSetting(store, SETTINGS.captions, viewer({ on: false, size: "large" }))).toThrow("full");
});
