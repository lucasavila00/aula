// The theme (#1157): `m.theme` is complete, `m.mergeTheme` lays parts over each other (the
// nearest value wins; the font files and the words add up), and a part with a group, a field or
// a value that a theme does not have is an error at the call that takes it.
import { expect, test } from "vitest";

import { AulaError, runUserCode } from "aula-engine";
import { m, type Rule } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { lazyVideo } from "./test-inputs.ts";
import { fileAsset, pageEngine } from "aula-engine/test";

test("m.theme gives every field of every group", async () => {
  await using _run = await videoRun(await pageEngine());
  // The default track never changes (#2013).
  expect(m.theme.music).toEqual({ track: "major-107" });
  // The core has no style rule (#1392): a kit gives them.
  expect(m.theme.rules).toEqual({});
  expect(m.theme.narration).toEqual({
    narrator: "aula/george",
    speakTitle: true,
    speakHeadings: true,
    paragraphPauseSeconds: 2,
    sentencePauseSeconds: 1,
    lexicon: {},
  });
  expect(m.theme.captions).toEqual({ on: true, size: "medium", colors: "white-on-dark" });
  expect(m.theme.picture).toMatchObject({
    ink: "#FFFFFF",
    headingFont: "Nunito Sans",
    headingWeight: 700,
    bodyFont: "Nunito Sans",
    bodyWeight: 400,
    monoFont: "JetBrains Mono",
    monoWeight: 400,
    fonts: [],
    card: m.card,
  });
});

test("the last part that gives a field wins; a part leaves the other fields", async () => {
  await using _run = await videoRun(await pageEngine());
  const kit: m.ThemePart = { picture: { background: "#101010", accent: "#FF0000" }, captions: { size: "large" } };
  const merged = m.mergeTheme(kit, { picture: { accent: "#00FF00" } });
  expect(merged).toEqual({
    picture: { background: "#101010", accent: "#00FF00" },
    captions: { size: "large" },
  });
  const full = m.mergeTheme(m.theme, merged);
  expect(full.picture).toEqual({ ...m.theme.picture, background: "#101010", accent: "#00FF00" });
  expect(full.captions).toEqual({ on: true, size: "large", colors: "white-on-dark" });
});

test("the captions of a playlist give their colours, and a video's part wins over each field; there is no position (#1356)", async () => {
  await using _run = await videoRun(await pageEngine());
  const playlist: m.ThemePart = { captions: { colors: "yellow-on-dark" } };
  const video: m.ThemePart = { captions: { colors: "white-on-dark" } };
  expect(m.mergeTheme(m.theme, playlist).captions).toEqual({
    on: true,
    size: "medium",
    colors: "yellow-on-dark",
  });
  expect(m.mergeTheme(m.theme, playlist, video).captions).toMatchObject({ colors: "white-on-dark" });
  expect("position" in m.theme.captions).toBe(false);
});

test("the ink of the video wins over the ink of the playlist, and the playlist over the kit", async () => {
  await using _run = await videoRun(await pageEngine());
  const kit: m.ThemePart = { picture: { ink: "#111111", background: "#FAFAFA" } };
  const playlist: m.ThemePart = { picture: { ink: "#222222" } };
  expect(m.mergeTheme(m.theme, kit, playlist).picture.ink).toBe("#222222");
  expect(m.mergeTheme(m.theme, kit, playlist, { picture: { ink: "#333333" } }).picture).toMatchObject({
    ink: "#333333",
    background: "#FAFAFA",
  });
  expect(m.mergeTheme(m.theme, { picture: { background: "#FAFAFA" } }).picture.ink).toBe("#FFFFFF");
});

/** The theme part `theme`, from JavaScript with no types: a merge checks it. */
const mergedPart = (theme: unknown): unknown => Reflect.apply(m.mergeTheme, undefined, [theme]);

test("a group, a field or a value that a theme does not have is an error at the call", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() => mergedPart({ colours: {} })).toThrow("m.mergeTheme: theme has no field colours");
  expect(() => mergedPart({ picture: { glow: "#FFFFFF" } })).toThrow("m.mergeTheme: theme.picture has no field glow");
  expect(() => mergedPart({ picture: { ink: "black" } })).toThrow(
    'm.mergeTheme: theme.picture.ink must be a colour "#RRGGBB"; it is "black"',
  );
  expect(() => Reflect.apply(m.mergeTheme, undefined, [{ picture: { ink: 0 } }])).toThrow(
    "m.mergeTheme: theme.picture.ink must be a colour",
  );
  expect(() => mergedPart({ picture: "dark" })).toThrow("m.mergeTheme: theme.picture must be an object of fields");
  expect(() => mergedPart({ picture: { background: 1 } })).toThrow(
    'theme.picture.background must be a colour "#RRGGBB"; it is 1',
  );
  expect(() => mergedPart({ picture: { headingSize: 0 } })).toThrow("theme.picture.headingSize must be a font size");
  expect(() => mergedPart({ picture: { bodyFont: "" } })).toThrow("theme.picture.bodyFont must be the name of a font");
  expect(() => mergedPart({ picture: { bodyWeight: "HEAVIEST" } })).toThrow("is not a Pango weight name");
  expect(() => mergedPart({ picture: { card: "m.card" } })).toThrow("theme.picture.card must be a function");
  expect(() => mergedPart({ picture: { fonts: [{ family: "", file: fileAsset("a.ttf") }] } })).toThrow(
    "theme.picture.fonts[0]: family must be a name",
  );
  // The author named the file with a wrong key: the error names the key.
  expect(() => mergedPart({ picture: { fonts: [{ family: "A", path: "a.ttf" }] } })).toThrow(
    "theme.picture.fonts[0] has no field path",
  );
  expect(() => mergedPart({ picture: { fonts: [{ family: "A" }] } })).toThrow(
    "theme.picture.fonts[0].file: give an imported file, not null",
  );
  const font = { family: "A", file: fileAsset("a.ttf") };
  expect(() => mergedPart({ picture: { fonts: [{ ...font, weigth: 700 }] } })).toThrow(
    "m.mergeTheme: theme.picture.fonts[0] has no field weigth",
  );
  expect(() => mergedPart({ narration: { lexicon: [] } })).toThrow("theme.narration.lexicon must be an object");
  expect(() => mergedPart({ captions: { size: "huge" } })).toThrow(
    'theme.captions.size must be "small" or "medium" or "large"; it is "huge"',
  );
  expect(() => mergedPart({ captions: { on: "yes" } })).toThrow("theme.captions.on must be true or false");
  expect(() => mergedPart({ captions: { position: "bottom" } })).toThrow(
    "m.mergeTheme: theme.captions has no field position",
  );
  expect(() => mergedPart({ captions: { colors: "#FFFF00" } })).toThrow(
    'theme.captions.colors must be "white-on-dark" or "yellow-on-dark"; it is "#FFFF00"',
  );
  expect(() => mergedPart({ picture: { background: { dark: "#000000" } } })).toThrow(
    'theme.picture.background must be a colour "#RRGGBB"',
  );
  // @ts-expect-error A picture has no logo.
  expect(() => m.mergeTheme({ picture: { logo: "x" } })).toThrow("m.mergeTheme: theme.picture has no field logo");
});

test("null in a theme is a missing key at each depth: the earlier value stays", async () => {
  await using _run = await videoRun(await pageEngine());
  const font = { family: "A", file: fileAsset("a.ttf") };
  const rule = slow({ factor: 3 });
  const kit: m.ThemePart = {
    picture: { ink: "#111111", fonts: [{ ...font, weight: 700 }] },
    narration: { lexicon: { GB: { ipa: "ˈɡɪɡəˌbaɪts" } } },
    rules: { "slow-move": rule },
  };
  const base = m.mergeTheme(m.theme, kit);
  for (const missing of [null, undefined]) {
    expect(m.mergeTheme(base, { picture: missing, rules: missing })).toEqual(base);
    expect(m.mergeTheme(base, { picture: { ink: missing, fonts: missing } })).toEqual(base);
    expect(m.mergeTheme(base, { rules: { "slow-move": missing } })).toEqual(base);
    expect(Reflect.apply(m.mergeTheme, undefined, [base, { narration: { lexicon: { GB: missing } } }])).toEqual(base);
    expect(m.mergeTheme(m.theme, { picture: { fonts: [{ ...font, weight: missing }] } }).picture.fonts).toEqual([font]);
    const options = mergedPart({ rules: { "slow-move": ["warn", { factor: missing }] } });
    expect(options).toEqual({ rules: { "slow-move": ["warn", {}] } });
    const languages = { es: missing, "pt-BR": { factor: missing } };
    const cleaned = mergedPart({ rules: { "slow-move": { ...rule, severity: missing, languages } } });
    expect(cleaned).toEqual({ rules: { "slow-move": { ...rule, languages: { "pt-BR": {} } } } });
  }
});

test("the music track of a playlist wins over the kit, and a video's over the playlist; a track that aula does not have is track-unknown (#1379)", async () => {
  await using _run = await videoRun(await pageEngine());
  const kit: m.ThemePart = { music: { track: "minor-94" } };
  expect(m.mergeTheme(m.theme, kit).music.track).toBe("minor-94");
  expect(m.mergeTheme(m.theme, kit, { captions: { on: false } }).music.track).toBe("minor-94");
  expect(m.mergeTheme(m.theme, kit, { music: { track: "major-125" } }).music.track).toBe("major-125");
  expect(codeOf(() => mergedPart({ music: { track: "lofi" } }))).toBe("track-unknown");
  expect(() => mergedPart({ music: { track: "lofi" } })).toThrow(
    'm.mergeTheme: theme.music.track: "lofi" is not a track of aula\'s music',
  );
  const ran = runUserCode(() => mergedPart({ music: { track: "lofi" } }));
  expect(ran._tag === "Left" && ran.left instanceof AulaError ? ran.left.diagnostic.hint : null).toBe(
    'give one of the tracks: "major-125", "minor-94", "major-107"',
  );
  expect(() => mergedPart({ music: { seed: "a" } })).toThrow("m.mergeTheme: theme.music has no field seed");
});

test("a video with music and no track gets major-107; a theme's track wins (#2013)", async () => {
  await using _run = await videoRun(await pageEngine());
  const music = { seed: "v" };
  expect(lazyVideo(music).music).toEqual({ seed: "v", track: "major-107" });
  expect(lazyVideo({ ...music, themes: [{ music: { track: "minor-94" } }] }).music).toEqual({
    seed: "v",
    track: "minor-94",
  });
  // A video with no music needs no track.
  expect(lazyVideo({}).music).toBe(false);
});

/** The code of the error of `run`, or undefined when it does not throw. */
const codeOf = (run: () => unknown): string | undefined | null => {
  const ran = runUserCode(run);
  if (ran._tag === "Right") return undefined;
  return ran.left instanceof AulaError ? ran.left.diagnostic.code : "not an AulaError";
};

/** A rule with no options, with a chapter hook that reports `message`. */
const probeRule = (message: string): Rule => ({
  summary: "A chapter reports its message.",
  options: {},
  create: () => ({ chapter: (_chapter, report) => report({ message }) }),
});

/** A whole-number rule with one `factor` option. */
const slow = (options: { factor: number }): Rule<{ factor: number }> => ({
  summary: "A move reports its factor.",
  options,
  create: () => ({}),
});

test('rules merge per id in the order ids first appear: "off"/"warn"/"error" set severity, options overlay', async () => {
  await using _run = await videoRun(await pageEngine());
  const a = slow({ factor: 3 });
  const b = slow({ factor: 5 });
  const merged = m.mergeTheme(
    m.theme,
    { rules: { "slow-move": a } },
    { rules: { "slow-move": ["warn", { factor: 4 }] } },
    { rules: { "slow-move": "error" } },
  );
  expect(merged.rules["slow-move"]).toEqual({ ...a, severity: "error", options: { factor: 4 } });
  // A later rule replaces the rule and its settings.
  const replaced = m.mergeTheme(
    m.theme,
    { rules: { "slow-move": ["warn", { factor: 4 }] } },
    { rules: { "slow-move": b } },
  );
  expect(replaced.rules["slow-move"]).toBe(b);
  // The rules stay in the order in which their ids first appear.
  const ordered = m.mergeTheme(
    m.theme,
    { rules: { b: probeRule("b"), a: slow({ factor: 3 }) } },
    { rules: { a: "off", c: probeRule("c") } },
  );
  expect(Object.keys(ordered.rules)).toEqual(["b", "a", "c"]);
  expect(ordered.rules["a"]?.severity).toBe("off");
});

test("mergeTheme is associative for settings: a later setting keeps the options of an earlier one", async () => {
  await using _run = await videoRun(await pageEngine());
  const slowRule: Rule<{ factor: number }> = {
    summary: "A move reports its factor.",
    options: { factor: 3 },
    create: () => ({}),
  };
  const rule = { rules: { "slow-move": slowRule } };
  const setting = { rules: { "slow-move": ["warn", { factor: 4 }] as const } };
  const later = { rules: { "slow-move": "error" as const } };
  const left = m.mergeTheme(m.mergeTheme(m.theme, rule, setting), later);
  const right = m.mergeTheme(m.theme, rule, m.mergeTheme(setting, later));
  expect(left).toEqual(right);
  expect(left.rules["slow-move"]).toMatchObject({ severity: "error", options: { factor: 4 } });
  expect(right.rules["slow-move"]).toMatchObject({ severity: "error", options: { factor: 4 } });
});

test("a theme setting wins over the language defaults of a rule for every language", async () => {
  await using _run = await videoRun(await pageEngine());
  const wordy: Rule<{ maxWords: number }> = {
    summary: "A paragraph reports its words.",
    options: { maxWords: 45 },
    languages: { "pt-BR": { maxWords: 40 }, es: { maxWords: 40 } },
    create: () => ({}),
  };
  const merged = m.mergeTheme(m.theme, { rules: { wordy } }, { rules: { wordy: ["warn", { maxWords: 50 }] } });
  expect(merged.rules["wordy"]?.options).toEqual({ maxWords: 50 });
  expect(merged.rules["wordy"]?.languages).toEqual({ "pt-BR": {}, es: {} });
  const later = m.mergeTheme(merged, { rules: { wordy: "error" } });
  expect(later.rules["wordy"]?.options).toEqual({ maxWords: 50 });
  expect(later.rules["wordy"]?.languages).toEqual({ "pt-BR": {}, es: {} });
});

test("a rule setting names an id of the theme, and an unknown id is an error with the nearest id", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(codeOf(() => lazyVideo({ theme: { rules: { "slow-mov": "off" } } }))).toBe("api-error");
  const projectTheme: m.ThemePart = { rules: { "slow-move": { options: { factor: 3 }, create: () => ({}) } } };
  expect(() => lazyVideo({ themes: [projectTheme], theme: { rules: { "slow-mov": "off" } } })).toThrow(
    'unknown rule id "slow-mov"; did you mean "slow-move"?',
  );
});

test("a rule setting checks its severity, options and option types at the complete theme", async () => {
  await using _run = await videoRun(await pageEngine());
  const slowRule: Rule<{ factor: number }> = {
    summary: "A move reports its factor.",
    options: { factor: 3 },
    create: () => ({}),
  };
  const projectTheme: m.ThemePart = { rules: { "slow-move": slowRule } };
  const atRoot = (theme: m.ThemePart) => lazyVideo({ themes: [projectTheme], theme });
  expect(() => atRoot({ rules: { "slow-move": ["warn", { speed: 4 }] } })).toThrow(
    'the rule "slow-move" has no option "speed"; its options are "factor"',
  );
  expect(() => atRoot({ rules: { "slow-move": ["warn", { factor: "4" }] } })).toThrow(
    'the rule "slow-move": the option "factor" must be a number; it is "4"',
  );
  expect(() => atRoot({ rules: { "slow-move": ["warn", { factor: Number.NaN }] } })).toThrow(
    'the rule "slow-move": the option "factor" must be a number; it is null',
  );
  expect(() => mergedPart({ rules: { "slow-move": "fatal" } })).toThrow(
    'the rule "slow-move" has the severity "fatal"; give "off", "warn" or "error"',
  );
  expect(() => mergedPart({ rules: { "slow-move": 3 } })).toThrow(
    'the rule "slow-move" must be "off", "warn", "error" or [severity, options]',
  );
  expect(() => mergedPart({ rules: { "slow-move": ["warn", 4] } })).toThrow(
    'the rule "slow-move": its options must be an object',
  );
  expect(() => mergedPart({ rules: [] })).toThrow("theme.rules must be an object of rules by id");
  expect(() => mergedPart({ rules: { "slow-move": {} } })).toThrow('theme.rules["slow-move"] is not a rule');
  const rule = (more: object) => () => mergedPart({ rules: { "slow-move": { ...slowRule, ...more } } });
  expect(rule({ severty: "error" })).toThrow('m.mergeTheme: theme.rules["slow-move"] has no field severty');
  expect(rule({ languages: { "pt-br": {} } })).toThrow('theme.rules["slow-move"].languages has no field pt-br');
  expect(rule({ languages: { es: { speed: 4 } } })).toThrow(
    'theme.rules["slow-move"].languages["es"]: the rule "slow-move" has no option "speed"; its options are "factor"',
  );
  expect(rule({ languages: { es: { factor: "4" } } })).toThrow('the option "factor" must be a number; it is "4"');
  expect(rule({ languages: { es: 4 } })).toThrow('the rule "slow-move": its options must be an object');
  expect(rule({ languages: 4 })).toThrow('theme.rules["slow-move"].languages must be an object of options by language');
  const noOptions: Rule = { summary: "A rule reports a finding.", options: {}, create: () => ({}) };
  const rootNo = { rules: { "layout-brief": noOptions } };
  expect(() => lazyVideo({ themes: [rootNo], theme: { rules: { "layout-brief": ["warn", { gap: 1 }] } } })).toThrow(
    'the rule "layout-brief" has no option "gap"; it has no options',
  );
});
