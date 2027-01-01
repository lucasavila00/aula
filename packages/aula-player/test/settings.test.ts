import { DEFAULT_MIX } from "aula-engine";
import type { NarrationLanguage } from "aula-contract";
import { expect, test } from "vitest";

import { memory } from "./fixtures/settings.ts";
import { spokenBy, VOICES } from "./fixtures/voices.ts";

import {
  type Choices,
  keepChoice,
  readSettings,
  SETTINGS,
  type SettingStore,
  RESOLUTION_OPTIONS,
  SPEED_OPTIONS,
  VIDEO,
  valueOf,
  videoValues,
  viewer,
} from "../src/settings.ts";

/** Each narration language. */
const LANGUAGES = ["en", "pt-BR", "es"] as const;

/** The setting `name` read on a project in `language` from a store with `text` at its key, and
 * whether the key stays. */
const readIn = <K extends keyof Choices>(
  name: K,
  text: string,
  language: NarrationLanguage,
): { value: Choices[K]; kept: boolean } => {
  const store = memory();
  const { key } = SETTINGS[name];
  store.entries.set(key, text);
  const value = readSettings(store, spokenBy(language))[name];
  return { value, kept: store.entries.has(key) };
};

/** `readIn` on an English project. */
const read = <K extends keyof Choices>(name: K, text: string): { value: Choices[K]; kept: boolean } =>
  readIn(name, text, "en");

test("the narrator parser takes each prebuilt voice of the video, and ignores the fields that it does not know", () => {
  for (const language of LANGUAGES)
    for (const narrator of spokenBy(language))
      expect(readIn("narrator", JSON.stringify({ narrator }), language)).toEqual({
        value: viewer(narrator),
        kept: true,
      });
  expect(read("narrator", '{"narrator":"acme/hugh","speed":2}').value).toEqual(viewer("acme/hugh"));
});

test("a narrator value that does not parse here, or an id that is not a voice of the video, is the video's value, and its key stays", () => {
  for (const text of [
    "{bad",
    "42",
    '"acme/hugh"',
    "{}",
    '{"narrator":1}',
    // An id that is not a voice of the video.
    '{"narrator":"acme/nobody"}',
  ])
    expect({ text, ...read("narrator", text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("a kept voice that does not speak the language of the project is the video's value, and its key stays (#1528)", () => {
  // The site of another language on the same origin kept it.
  for (const language of LANGUAGES)
    for (const narrator of VOICES.map((voice) => voice.id).filter((id) => !spokenBy(language).includes(id))) {
      const text = JSON.stringify({ narrator });
      expect({ language, ...readIn("narrator", text, language) }).toEqual({
        language,
        value: VIDEO,
        kept: true,
      });
    }
});

test("each setting has one key on every site of the origin, and a page of another language ignores the kept voice and keeps it (#2794)", () => {
  const origin = memory();
  const picked: Choices = {
    narrator: viewer("aula/george"),
    captions: viewer({ on: false, size: "large" }),
    captionColors: viewer("yellow-on-dark"),
    captionWords: viewer(true),
    autoplay: viewer(false),
    speed: viewer(1.5),
    volume: viewer({ level: 0.5, muted: true }),
    mix: viewer({ ...DEFAULT_MIX, underVoiceLu: 30 }),
    resolution: viewer(0.5),
    mode: viewer("dark"),
  };
  keepChoice(origin, "narrator", picked.narrator);
  keepChoice(origin, "captions", picked.captions);
  keepChoice(origin, "captionColors", picked.captionColors);
  keepChoice(origin, "captionWords", picked.captionWords);
  keepChoice(origin, "autoplay", picked.autoplay);
  keepChoice(origin, "speed", picked.speed);
  keepChoice(origin, "volume", picked.volume);
  keepChoice(origin, "mix", picked.mix);
  keepChoice(origin, "resolution", picked.resolution);
  keepChoice(origin, "mode", picked.mode);
  expect(readSettings(origin, spokenBy("en"))).toEqual(picked);
  expect([...origin.entries.keys()].toSorted()).toEqual(
    Object.values(SETTINGS)
      .map((setting) => setting.key)
      .toSorted(),
  );
  expect(origin.getItem("aula.speed")).toBe('{"speed":1.5}');
  expect(readSettings(origin, spokenBy("pt-BR"))).toEqual({ ...picked, narrator: VIDEO });
  expect(readSettings(origin, spokenBy("en")).narrator).toEqual(picked.narrator);
  // The reset removes the key.
  keepChoice(origin, "speed", VIDEO);
  expect(origin.getItem("aula.speed")).toBeNull();
});

test("the captions parser takes the valid shapes, and ignores the fields that it does not know", () => {
  expect(read("captions", '{"on":false,"size":"large"}')).toEqual({
    value: viewer({ on: false, size: "large" }),
    kept: true,
  });
  expect(read("captions", '{"on":true,"size":"small","color":"red"}').value).toMatchObject({
    _tag: "viewer",
    value: { on: true, size: "small" },
  });
});

test("a captions value that does not parse here is the video's value, and its key stays", () => {
  for (const text of ["{bad", "true", '{"on":"yes","size":"small"}', '{"on":true,"size":"huge"}', '{"size":"small"}'])
    expect({ text, ...read("captions", text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the caption colours parser takes each value of the menu; a value that does not parse is the video's value, and its key stays (#1159)", () => {
  expect(read("captionColors", '{"colors":"yellow-on-dark"}')).toEqual({
    value: viewer("yellow-on-dark"),
    kept: true,
  });
  for (const text of ['{"colors":"#FFFF00"}', '{"colors":"black-on-white"}', '{"color":"yellow-on-dark"}'])
    expect({ text, ...read("captionColors", text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the speed parser takes each speed of the menu, and nothing else; a value that does not parse is the video's value, and its key stays", () => {
  for (const { value: speed } of SPEED_OPTIONS)
    expect(read("speed", JSON.stringify({ speed }))).toEqual({ value: viewer(speed), kept: true });
  for (const text of ["{bad", "1.5", '{"speed":4}', '{"speed":"2"}', '{"speed":0.5}', "{}"])
    expect({ text, ...read("speed", text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the resolution parser takes each size of the menu, and nothing else; a value that does not parse is Auto, and its key stays", () => {
  for (const { value: resolution } of RESOLUTION_OPTIONS)
    expect(read("resolution", JSON.stringify({ resolution }))).toEqual({
      value: viewer(resolution),
      kept: true,
    });
  for (const text of ["{bad", "0.5", '{"resolution":0.6}', '{"resolution":"0.5"}', "{}"])
    expect({ text, ...read("resolution", text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the volume parser takes a level from 0 to 1 and the mute; another value is the video's value, and its key stays", () => {
  for (const volume of [
    { level: 0, muted: false },
    { level: 1, muted: true },
  ])
    expect(read("volume", JSON.stringify(volume))).toEqual({ value: viewer(volume), kept: true });
  for (const text of ["{bad", "0.5", '{"level":0.5}', '{"level":1.5,"muted":false}', '{"level":-1,"muted":false}'])
    expect({ text, ...read("volume", text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the mix parser takes its shape, and ignores the fields that it does not know", () => {
  const loud = { ...DEFAULT_MIX, underVoiceLu: 18, ducksDb: { ...DEFAULT_MIX.ducksDb, bass: 0 } };
  expect(read("mix", JSON.stringify({ ...loud, reverb: 1 })).value).toEqual(viewer(loud));
  // The video's value of the mix is the mix of the site.
  expect(videoValues(null, "light", 1, null).mix).toEqual(DEFAULT_MIX);
});

test("the mode parser takes light and dark; a value that does not parse is Auto, and its key stays", () => {
  expect(read("mode", '{"mode":"dark"}')).toEqual({ value: viewer("dark"), kept: true });
  expect(read("mode", '{"mode":"light","contrast":"high"}').value).toEqual(viewer("light"));
  for (const text of ["{bad", '"dark"', '{"mode":"auto"}', '{"mode":"sepia"}', "{}"])
    expect({ text, ...read("mode", text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("a mix value that does not parse here, or with a time under 0, is the video's value, and its key stays", () => {
  const { ducksDb: _ducks, ...flat } = DEFAULT_MIX;
  for (const text of [
    "{bad",
    JSON.stringify(flat),
    JSON.stringify({ ...DEFAULT_MIX, ducksDb: { pulse: -14 } }),
    JSON.stringify({ ...DEFAULT_MIX, holdSeconds: -1 }),
    JSON.stringify({ ...DEFAULT_MIX, underVoiceLu: -1 }),
    JSON.stringify({ ...DEFAULT_MIX, underVoiceLu: null }),
  ])
    expect({ text, ...read("mix", text) }).toEqual({ text, value: VIDEO, kept: true });
  // A duck under 0 dB is a value of the mix.
  expect(read("mix", JSON.stringify({ ...DEFAULT_MIX, cardDuckDb: -40 })).value).toEqual(
    viewer({ ...DEFAULT_MIX, cardDuckDb: -40 }),
  );
});

test("a setting with no key is the video's value; a pick keeps the viewer's value, even the video's own; the reset removes the key", () => {
  const store = memory();
  expect(readSettings(store, spokenBy("en"))).toEqual({
    narrator: VIDEO,
    captions: VIDEO,
    captionColors: VIDEO,
    captionWords: VIDEO,
    autoplay: VIDEO,
    speed: VIDEO,
    volume: VIDEO,
    mix: VIDEO,
    resolution: VIDEO,
    mode: VIDEO,
  });
  keepChoice(store, "captions", viewer({ on: false, size: "medium" }));
  expect(store.getItem(SETTINGS.captions.key)).toBe('{"on":false,"size":"medium"}');
  expect(readSettings(store, spokenBy("en")).captions).toEqual(viewer({ on: false, size: "medium" }));
  // The viewer's value that is the default is still the viewer's: it holds for a video whose
  // theme gives another value.
  keepChoice(store, "captions", viewer({ on: true, size: "medium" }));
  expect(readSettings(store, spokenBy("en")).captions).toEqual(viewer({ on: true, size: "medium" }));
  keepChoice(store, "captions", VIDEO);
  expect(store.entries.has(SETTINGS.captions.key)).toBe(false);
  keepChoice(store, "speed", viewer(1));
  expect(store.getItem(SETTINGS.speed.key)).toBe('{"speed":1}');
  keepChoice(store, "narrator", viewer("acme/hugh"));
  expect(store.getItem(SETTINGS.narrator.key)).toBe('{"narrator":"acme/hugh"}');
  keepChoice(store, "captionWords", viewer(true));
  expect(store.getItem(SETTINGS.captionWords.key)).toBe('{"on":true}');
  keepChoice(store, "mode", viewer("dark"));
  expect(store.getItem(SETTINGS.mode.key)).toBe('{"mode":"dark"}');
  keepChoice(store, "captionColors", viewer("yellow-on-dark"));
  expect(store.getItem("aula.captions.colors")).toBe('{"colors":"yellow-on-dark"}');
  expect(readSettings(store, spokenBy("en"))).toEqual({
    narrator: viewer("acme/hugh"),
    captions: VIDEO,
    captionColors: viewer("yellow-on-dark"),
    captionWords: viewer(true),
    autoplay: VIDEO,
    speed: viewer(1),
    volume: VIDEO,
    mix: VIDEO,
    resolution: VIDEO,
    mode: viewer("dark"),
  });
  // The mix keeps its value as it is.
  keepChoice(store, "mix", viewer({ ...DEFAULT_MIX, underVoiceLu: 30 }));
  expect(readSettings(store, spokenBy("en")).mix).toEqual(viewer({ ...DEFAULT_MIX, underVoiceLu: 30 }));
  keepChoice(store, "mix", VIDEO);
  keepChoice(store, "narrator", VIDEO);
  keepChoice(store, "captionWords", VIDEO);
  keepChoice(store, "speed", VIDEO);
  keepChoice(store, "mode", VIDEO);
  keepChoice(store, "captionColors", VIDEO);
  expect(store.entries.size).toBe(0);
});

test("the video's value comes from the theme of the video: its captions (with their colours); the speed, the volume, the mark of the spoken word and the mix, with no field in the theme, are their defaults; the resolution's is the size of Auto; the mode's is the browser's mode", () => {
  expect(videoValues(null, "light", 1, null)).toEqual({
    narrator: "",
    captions: { on: true, size: "medium" },
    captionColors: "white-on-dark",
    captionWords: false,
    autoplay: true,
    speed: 1,
    volume: { level: 1, muted: false },
    mix: DEFAULT_MIX,
    resolution: 1,
    mode: "light",
  });
  const theme = {
    captions: { on: false, size: "large", colors: "yellow-on-dark" },
  } as const;
  expect(videoValues(theme, "dark", 0.5, "acme/maeve")).toEqual({
    narrator: "acme/maeve",
    captions: { on: false, size: "large" },
    captionColors: "yellow-on-dark",
    captionWords: false,
    autoplay: true,
    speed: 1,
    volume: { level: 1, muted: false },
    mix: DEFAULT_MIX,
    resolution: 0.5,
    mode: "dark",
  });
  // The value of a setting: the viewer's value, else the video's value.
  expect(valueOf(VIDEO, videoValues(theme, "dark", 0.5, null).captions)).toEqual({
    on: false,
    size: "large",
  });
  expect(valueOf(viewer({ on: true, size: "small" }), videoValues(theme, "dark", 0.5, null).captions)).toEqual({
    on: true,
    size: "small",
  });
});

test("an error of the storage goes up", () => {
  const store: SettingStore = {
    ...memory(),
    setItem: () => {
      throw new DOMException("full", "QuotaExceededError");
    },
  };
  expect(() => keepChoice(store, "captions", viewer({ on: false, size: "large" }))).toThrow("full");
});
