import { speaks, voices } from "@beff/aula-core";
import { MUSIC_MIX } from "@beff/aula-narration";
import { expect, test } from "vitest";

import {
  type Choice,
  keepChoice,
  narratorSetting,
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

/** The setting `name` read from a store with `text` at its key, and whether the key stays. */
const read = <T>(setting: Setting<T>, text: string): { value: Choice<T>; kept: boolean } => {
  const store = memory({ [setting.key]: text });
  const value = readSetting(store, setting);
  return { value, kept: store.entries.has(setting.key) };
};

test("the narrator parser takes each id of NARRATORS that speaks the language, and ignores the fields that it does not know; 'recommended' is the video's value", () => {
  expect(read(narratorSetting("en"), '{"_tag":"recommended"}')).toEqual({ value: VIDEO, kept: true });
  for (const narrator of voices.filter((voice) => speaks(voice, "en")))
    expect(read(narratorSetting("en"), JSON.stringify({ _tag: "picked", narrator }))).toEqual({
      value: viewer(narrator),
      kept: true,
    });
  expect(read(narratorSetting("en"), '{"_tag":"picked","narrator":"phonon/hugh","speed":2}').value).toEqual(
    viewer("phonon/hugh"),
  );
});

test("a narrator value that does not parse here, or an id that is not in NARRATORS, is the video's value, and its key stays", () => {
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
    expect({ text, ...read(narratorSetting("en"), text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("a kept voice that does not speak the language of the root is the video's value, and its key stays (#1528)", () => {
  for (const language of ["en", "pt-BR", "es-419"] as const)
    for (const narrator of voices.filter((voice) => !speaks(voice, language))) {
      const text = JSON.stringify({ _tag: "picked", narrator });
      expect({ language, ...read(narratorSetting(language), text) }).toEqual({ language, value: VIDEO, kept: true });
    }
});

test("each language keeps its own pick of the narrator (#1528): a pick on an en root leaves a pt-BR root at 'recommended', and each pick survives a pick in the other language", () => {
  expect(narratorSetting("en").key).toBe("aula.narrator.en");
  expect(narratorSetting("pt-BR").key).toBe("aula.narrator.pt-BR");
  expect(narratorSetting("es-419").key).toBe("aula.narrator.es-419");
  const store = memory({});
  keepChoice(store, "en", "narrator", viewer("phonon/hugh"));
  expect(readSettings(store, "en").narrator).toEqual(viewer("phonon/hugh"));
  expect(readSettings(store, "pt-BR").narrator).toEqual(VIDEO);
  const portuguese = voices.find((voice) => voice !== "aula/aula" && speaks(voice, "pt-BR"));
  if (portuguese == null) throw new Error("no Portuguese voice in NARRATORS");
  keepChoice(store, "pt-BR", "narrator", viewer(portuguese));
  expect(readSettings(store, "pt-BR").narrator).toEqual(viewer(portuguese));
  expect(readSettings(store, "en").narrator).toEqual(viewer("phonon/hugh"));
  keepChoice(store, "en", "narrator", viewer("aula/aula"));
  expect(readSettings(store, "en").narrator).toEqual(viewer("aula/aula"));
  expect(readSettings(store, "pt-BR").narrator).toEqual(viewer(portuguese));
  // The one key of every language before #1528 is not read.
  const old = memory({ "aula.narrator": '{"_tag":"picked","narrator":"phonon/hugh"}' });
  expect(readSettings(old, "en").narrator).toEqual(VIDEO);
  // The other settings keep one key for every language.
  keepChoice(store, "en", "speed", viewer(1.5));
  expect(readSettings(store, "pt-BR").speed).toEqual(viewer(1.5));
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

test("a stored aula.captions.position value is ignored (#1356): there is no such setting, and its key stays", () => {
  expect(SETTINGS).not.toHaveProperty("captionPosition");
  const store = memory({ "aula.captions.position": '{"position":"top"}' });
  expect(readSettings(store, "en").captions).toEqual(VIDEO);
  expect(store.entries.get("aula.captions.position")).toBe('{"position":"top"}');
});

test("the speed parser takes each speed of the menu, and nothing else; a value that does not parse is the video's value, and its key stays", () => {
  for (const speed of SPEEDS)
    expect(read(SETTINGS.speed, JSON.stringify({ speed }))).toEqual({ value: viewer(speed), kept: true });
  for (const text of ["{bad", "1.5", '{"speed":3}', '{"speed":"2"}', '{"speed":0.5}', "{}"])
    expect({ text, ...read(SETTINGS.speed, text) }).toEqual({ text, value: VIDEO, kept: true });
});

test("the pauses and the mix parsers take their shapes, and ignore the fields that they do not know", () => {
  expect(read(SETTINGS.pauses, '{"paragraphPauseSeconds":0.5,"sentencePauseSeconds":0}')).toEqual({
    value: viewer({ paragraphPauseSeconds: 0.5, sentencePauseSeconds: 0 }),
    kept: true,
  });
  const loud = { ...MUSIC_MIX, levelDb: -6, ducksDb: { ...MUSIC_MIX.ducksDb, bass: 0 } };
  expect(read(SETTINGS.mix, JSON.stringify({ ...loud, reverb: 1 })).value).toEqual(viewer(loud));
  // The video's value of the mix is aula's mix.
  expect(SETTINGS.mix.default).toEqual(MUSIC_MIX);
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
  const { ducksDb: _ducks, ...flat } = MUSIC_MIX;
  for (const text of [
    "{bad",
    JSON.stringify(flat),
    JSON.stringify({ ...MUSIC_MIX, ducksDb: { pulse: -14 } }),
    JSON.stringify({ ...MUSIC_MIX, holdSeconds: -1 }),
    JSON.stringify({ ...MUSIC_MIX, levelDb: null }),
  ])
    expect({ text, ...read(SETTINGS.mix, text) }).toEqual({ text, value: VIDEO, kept: true });
  // A level or a duck under 0 dB is a value of the mix.
  expect(read(SETTINGS.mix, JSON.stringify({ ...MUSIC_MIX, cardDuckDb: -40 })).value).toEqual(
    viewer({ ...MUSIC_MIX, cardDuckDb: -40 }),
  );
});

test("a setting with no key is the video's value; a pick keeps the viewer's value, even the video's own; the reset removes the key", () => {
  const store = memory({});
  expect(readSettings(store, "en")).toEqual({
    narrator: VIDEO,
    captions: VIDEO,
    captionColors: VIDEO,
    captionWords: VIDEO,
    speed: VIDEO,
    pauses: VIDEO,
    mix: VIDEO,
    mode: VIDEO,
  });
  writeSetting(store, SETTINGS.captions, viewer({ on: false, size: "medium" }));
  expect(store.getItem(SETTINGS.captions.key)).toBe('{"on":false,"size":"medium"}');
  expect(readSetting(store, SETTINGS.captions)).toEqual(viewer({ on: false, size: "medium" }));
  // The viewer's value that is the default is still the viewer's: it holds for a video whose
  // theme gives another value.
  writeSetting(store, SETTINGS.captions, viewer({ on: true, size: "medium" }));
  expect(readSetting(store, SETTINGS.captions)).toEqual(viewer({ on: true, size: "medium" }));
  writeSetting(store, SETTINGS.captions, VIDEO);
  expect(store.entries.has(SETTINGS.captions.key)).toBe(false);
  writeSetting(store, SETTINGS.speed, viewer(1));
  expect(store.getItem(SETTINGS.speed.key)).toBe('{"speed":1}');
  writeSetting(store, narratorSetting("en"), viewer("phonon/hugh"));
  expect(store.getItem(narratorSetting("en").key)).toBe('{"_tag":"picked","narrator":"phonon/hugh"}');
  writeSetting(store, SETTINGS.captionWords, viewer(true));
  expect(store.getItem(SETTINGS.captionWords.key)).toBe('{"on":true}');
  writeSetting(store, SETTINGS.mode, viewer("dark"));
  expect(store.getItem(SETTINGS.mode.key)).toBe('{"mode":"dark"}');
  writeSetting(store, SETTINGS.captionColors, viewer("yellow-on-dark"));
  expect(store.getItem("aula.captions.colors")).toBe('{"colors":"yellow-on-dark"}');
  expect(readSettings(store, "en")).toEqual({
    narrator: viewer("phonon/hugh"),
    captions: VIDEO,
    captionColors: viewer("yellow-on-dark"),
    captionWords: viewer(true),
    speed: viewer(1),
    pauses: VIDEO,
    mix: VIDEO,
    mode: viewer("dark"),
  });
  // The pauses and the mix keep their value as it is.
  writeSetting(store, SETTINGS.pauses, viewer({ paragraphPauseSeconds: 1, sentencePauseSeconds: 0.5 }));
  expect(store.getItem(SETTINGS.pauses.key)).toBe('{"paragraphPauseSeconds":1,"sentencePauseSeconds":0.5}');
  writeSetting(store, SETTINGS.mix, viewer({ ...MUSIC_MIX, levelDb: -20 }));
  expect(readSetting(store, SETTINGS.mix)).toEqual(viewer({ ...MUSIC_MIX, levelDb: -20 }));
  writeSetting(store, SETTINGS.pauses, VIDEO);
  writeSetting(store, SETTINGS.mix, VIDEO);
  writeSetting(store, narratorSetting("en"), VIDEO);
  writeSetting(store, SETTINGS.captionWords, VIDEO);
  writeSetting(store, SETTINGS.speed, VIDEO);
  writeSetting(store, SETTINGS.mode, VIDEO);
  writeSetting(store, SETTINGS.captionColors, VIDEO);
  expect(store.entries.size).toBe(0);
});

test("the video's value comes from the theme of the video: its narrator, its captions (with their colours) and its pauses; the speed, the mark of the spoken word and the mix, with no field in the theme, are their defaults; the mode's is the browser's mode", () => {
  const pauses = { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 };
  expect(videoValues(null, "light")).toEqual({
    narrator: "aula/aula",
    captions: { on: true, size: "medium" },
    captionColors: "white-on-dark",
    captionWords: false,
    speed: 1,
    pauses,
    mix: MUSIC_MIX,
    mode: "light",
  });
  const slow = { paragraphPauseSeconds: 3, sentencePauseSeconds: 0.5 };
  const theme = {
    narrator: "phonon/maeve",
    captions: { on: false, size: "large", colors: "yellow-on-dark" },
    pauses: slow,
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#0F1318",
  } as const;
  expect(videoValues(theme, "dark")).toEqual({
    narrator: "phonon/maeve",
    captions: { on: false, size: "large" },
    captionColors: "yellow-on-dark",
    captionWords: false,
    speed: 1,
    pauses: slow,
    mix: MUSIC_MIX,
    mode: "dark",
  });
  // The value of a setting: the viewer's value, else the video's value.
  expect(valueOf(VIDEO, videoValues(theme, "dark").captions)).toEqual({ on: false, size: "large" });
  expect(valueOf(viewer({ on: true, size: "small" }), videoValues(theme, "dark").captions)).toEqual({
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
