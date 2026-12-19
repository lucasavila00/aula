// The theme (#1157): `m.theme` is complete, `m.mergeTheme` lays parts over each other (the
// nearest value wins; the font files and the words add up), and a part with a group, a field or
// a value that a theme does not have is an error at the call that takes it.
import { expect, test } from "vitest";

import { fileAsset, AulaError, runUserCode } from "aula-engine";
import { AulaThumbnail, AulaVideo, isAulaVideo, m, resolveVideo, say, videoRun, type Rule } from "../src/index.ts";
import { EN } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

test("m.theme gives every field of every group", async () => {
  await using run = await videoRun(await nodeEngine());
  // aula has no default track (#1629).
  expect(m.theme.music).toEqual({});
  expect(m.theme.mode).toBe("viewer");
  // The core has no style rule (#1392): a kit gives them.
  expect(m.theme.rules).toEqual({});
  expect(m.theme.narration).toEqual({
    narrator: "aula/aula",
    paragraphPauseSeconds: 2,
    sentencePauseSeconds: 1,
    lexicon: {},
  });
  expect(m.theme.captions).toEqual({ on: true, size: "medium", colors: "white-on-dark" });
  expect(m.theme.page).toEqual({ accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true });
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
  await using run = await videoRun(await nodeEngine());
  const kit: m.ThemePart = { picture: { background: "#101010", accent: "#FF0000" }, captions: { size: "large" } };
  const merged = m.mergeTheme(kit, { picture: { accent: "#00FF00" }, page: { accent: { light: "#123456" } } });
  expect(merged).toEqual({
    picture: { background: "#101010", accent: "#00FF00" },
    captions: { size: "large" },
    page: { accent: { light: "#123456" } },
  });
  const full = m.mergeTheme(m.theme, merged);
  expect(full.picture).toEqual({ ...m.theme.picture, background: "#101010", accent: "#00FF00" });
  expect(full.captions).toEqual({ on: true, size: "large", colors: "white-on-dark" });
  expect(full.page).toEqual({ accent: { light: "#123456", dark: "#8AB4F8" }, article: true, slides: true });
  expect(full.mode).toBe("viewer");
});

test("the captions of a series give their colours, and a video's part wins over each field; there is no position (#1356)", async () => {
  await using run = await videoRun(await nodeEngine());
  const series: m.ThemePart = { captions: { colors: "yellow-on-dark" } };
  const video: m.ThemePart = { captions: { colors: "white-on-dark" } };
  expect(m.mergeTheme(m.theme, series).captions).toEqual({
    on: true,
    size: "medium",
    colors: "yellow-on-dark",
  });
  expect(m.mergeTheme(m.theme, series, video).captions).toMatchObject({ colors: "white-on-dark" });
  expect("position" in m.theme.captions).toBe(false);
});

test("each mode of a page colour merges on its own; a plain colour is the colour of the mode that its part forces", async () => {
  await using run = await videoRun(await nodeEngine());
  const brand = m.mergeTheme(m.theme, { page: { accent: { light: "#0000AA", dark: "#AAAAFF" } } });
  expect(m.mergeTheme(brand, { page: { accent: { dark: "#FFAA00" } } }).page.accent).toEqual({
    light: "#0000AA",
    dark: "#FFAA00",
  });
  const paper = m.mergeTheme(brand, { mode: "light", page: { accent: "#550000" } });
  expect(paper.mode).toBe("light");
  expect(paper.page.accent).toEqual({ light: "#550000", dark: "#AAAAFF" });
  const night = m.mergeTheme(m.theme, { mode: "dark", page: { accent: "#FF8080" } });
  expect(night.page.accent).toEqual({ light: "#0B57D0", dark: "#FF8080" });
  // A later part keeps the forced mode of an earlier one, and can give the viewer the choice again.
  expect(m.mergeTheme(paper, { captions: { on: false } }).mode).toBe("light");
  expect(m.mergeTheme(paper, { mode: "viewer" }).mode).toBe("viewer");
  // The picture keeps one colour in both modes.
  expect(paper.picture.background).toBe("#0F1318");
});

test("a series turns the article off, a video of it turns it on again, and the accent of the series stays", async () => {
  await using run = await videoRun(await nodeEngine());
  const series = m.mergeTheme(m.theme, { page: { article: false, accent: { light: "#123456" } } });
  expect(series.page).toEqual({ accent: { light: "#123456", dark: "#8AB4F8" }, article: false, slides: true });
  expect(m.mergeTheme(series, { page: { article: true } }).page).toEqual({
    accent: { light: "#123456", dark: "#8AB4F8" },
    article: true,
    slides: true,
  });
});

test("the ink of the video wins over the ink of the series, and the series over the kit", async () => {
  await using run = await videoRun(await nodeEngine());
  const kit: m.ThemePart = { picture: { ink: "#111111", background: "#FAFAFA" } };
  const series: m.ThemePart = { picture: { ink: "#222222" } };
  expect(m.mergeTheme(m.theme, kit, series).picture.ink).toBe("#222222");
  expect(m.mergeTheme(m.theme, kit, series, { picture: { ink: "#333333" } }).picture).toMatchObject({
    ink: "#333333",
    background: "#FAFAFA",
  });
  expect(m.mergeTheme(m.theme, { picture: { background: "#FAFAFA" } }).picture.ink).toBe("#FFFFFF");
});

/** A video with the theme part `theme`, from JavaScript with no types. */
const videoWith = (theme: unknown): unknown =>
  Reflect.apply(AulaVideo, undefined, [
    {
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "v",
      title: say`V`,
      music: false,
      chapters: [],
      theme,
    },
  ]);

test("a group, a field or a value that a theme does not have is an error at the call", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(() => videoWith({ colours: {} })).toThrow("AulaVideo: a theme has no group colours");
  expect(() => videoWith({ picture: { glow: "#FFFFFF" } })).toThrow("AulaVideo: theme.picture has no field glow");
  expect(() => videoWith({ picture: { ink: "black" } })).toThrow(
    'AulaVideo: theme.picture.ink must be a colour "#RRGGBB"; it is "black"',
  );
  expect(() => Reflect.apply(m.mergeTheme, undefined, [{ picture: { ink: 0 } }])).toThrow(
    "m.mergeTheme: theme.picture.ink must be a colour",
  );
  expect(() => videoWith({ picture: "dark" })).toThrow("AulaVideo: theme.picture must be an object of fields");
  expect(() => videoWith({ picture: { background: 1 } })).toThrow(
    'theme.picture.background must be a colour "#RRGGBB"; it is 1',
  );
  expect(() => videoWith({ picture: { headingSize: 0 } })).toThrow("theme.picture.headingSize must be a font size");
  expect(() => videoWith({ picture: { bodyFont: "" } })).toThrow("theme.picture.bodyFont must be the name of a font");
  expect(() => videoWith({ picture: { bodyWeight: "HEAVIEST" } })).toThrow("is not a Pango weight name");
  expect(() => videoWith({ picture: { card: "m.card" } })).toThrow("theme.picture.card must be a function");
  expect(() => videoWith({ picture: { fonts: [{ family: "", file: fileAsset("a.ttf") }] } })).toThrow(
    "theme.picture.fonts[0]: family must be a name",
  );
  expect(() => videoWith({ picture: { fonts: [{ family: "A", path: "a.ttf" }] } })).toThrow(
    "theme.picture.fonts[0].file: give an imported file, not null",
  );
  expect(() => videoWith({ narration: { lexicon: [] } })).toThrow("theme.narration.lexicon must be an object");
  expect(() => videoWith({ captions: { size: "huge" } })).toThrow(
    'theme.captions.size must be "small" or "medium" or "large"; it is "huge"',
  );
  expect(() => videoWith({ captions: { on: "yes" } })).toThrow("theme.captions.on must be true or false");
  expect(() => videoWith({ captions: { position: "bottom" } })).toThrow(
    "AulaVideo: theme.captions has no field position",
  );
  expect(() => videoWith({ captions: { colors: "#FFFF00" } })).toThrow(
    'theme.captions.colors must be "white-on-dark" or "yellow-on-dark"; it is "#FFFF00"',
  );
  expect(() => videoWith({ page: { article: "no" } })).toThrow('theme.page.article must be true or false; it is "no"');
  expect(() => videoWith({ page: { slides: "no" } })).toThrow('theme.page.slides must be true or false; it is "no"');
  expect(() => videoWith({ page: { accent: null } })).toThrow(
    "theme.page.accent must be a colour string or a pair of colours",
  );
  expect(() => videoWith({ page: { accent: "#123456" } })).toThrow(
    "theme.page.accent: a plain colour needs a forced mode; give the colour of each mode",
  );
  expect(() => videoWith({ mode: "viewer", page: { accent: "#123456" } })).toThrow(
    "a plain colour needs a forced mode",
  );
  expect(() => videoWith({ page: { accent: { sepia: "#123456" } } })).toThrow(
    "theme.page.accent: a colour has no mode sepia",
  );
  expect(() => videoWith({ page: { accent: { dark: 1 } } })).toThrow(
    'theme.page.accent.dark must be a colour "#RRGGBB"; it is 1',
  );
  expect(() => videoWith({ page: { accent: { light: "blue" } } })).toThrow(
    'theme.page.accent.light must be a colour "#RRGGBB"; it is "blue"',
  );
  expect(() => videoWith({ mode: "auto" })).toThrow('theme.mode must be "viewer" or "light" or "dark"; it is "auto"');
  expect(() => videoWith({ picture: { background: { dark: "#000000" } } })).toThrow(
    'theme.picture.background must be a colour "#RRGGBB"',
  );
  // A part leaves out a field that it does not give: undefined is not a value.
  expect(() => videoWith({ picture: { background: undefined } })).toThrow("theme.picture.background must be a colour");
  // @ts-expect-error A page has no logo.
  expect(() => m.mergeTheme({ page: { logo: "x" } })).toThrow("m.mergeTheme: theme.page has no field logo");
});

test("the music track of a series wins over the kit, and a video's over the series; a track that aula does not have is track-unknown (#1379)", async () => {
  await using run = await videoRun(await nodeEngine());
  const kit: m.ThemePart = { music: { track: "minor-94" } };
  expect(m.mergeTheme(m.theme, kit).music.track).toBe("minor-94");
  expect(m.mergeTheme(m.theme, kit, { captions: { on: false } }).music.track).toBe("minor-94");
  expect(m.mergeTheme(m.theme, kit, { music: { track: "major-125" } }).music.track).toBe("major-125");
  expect(codeOf(() => videoWith({ music: { track: "lofi" } }))).toBe("track-unknown");
  expect(() => videoWith({ music: { track: "lofi" } })).toThrow(
    'AulaVideo: theme.music.track: "lofi" is not a track of aula\'s music',
  );
  const ran = runUserCode(() => videoWith({ music: { track: "lofi" } }));
  expect(ran._tag === "Left" && ran.left instanceof AulaError ? ran.left.diagnostic.hint : null).toBe(
    'give one of the tracks: "minor-94", "major-107", "major-125"',
  );
  expect(() => videoWith({ music: { seed: "a" } })).toThrow("AulaVideo: theme.music has no field seed");
});

test("a video with music needs a track: no theme gives one by default (#1629)", async () => {
  await using run = await videoRun(await nodeEngine());
  const video = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "v",
    title: say`V`,
    music: { seed: "v" },
    chapters: [],
  });
  expect(codeOf(() => resolveVideo(video, EN))).toBe("track-missing");
  const ran = runUserCode(() => resolveVideo(video, EN));
  expect(ran._tag === "Left" && ran.left instanceof AulaError ? ran.left.diagnostic.hint : null).toBe(
    'give music: { track } in the theme of the repository, a series or the video, one of the tracks: "minor-94", "major-107", "major-125"',
  );
  const repositoryTheme: m.ThemePart = { music: { track: "major-107" } };
  expect(resolveVideo(video, { ...EN, repositoryTheme }).music).toEqual({ seed: "v", track: "major-107" });
  // A video with no music needs no track.
  const silent = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "s",
    title: say`S`,
    music: false,
    chapters: [],
  });
  expect(resolveVideo(silent, EN).music).toBe(false);
});

/** The code of the error of `run`, or undefined when it does not throw. */
const codeOf = (run: () => unknown): string | undefined | null => {
  const ran = runUserCode(run);
  if (ran._tag === "Right") return undefined;
  return ran.left instanceof AulaError ? ran.left.diagnostic.code : "not an AulaError";
};

/** The video of `theme`, resolved: the resolve checks the contrast of the accent, as it needs the
 * engine. */
const resolved = (theme: unknown): unknown => {
  const video = videoWith(theme);
  if (!isAulaVideo(video)) throw new Error("not a video");
  return resolveVideo(video, EN);
};

test("the accent of the page needs 4.5:1 on the page of its mode, and on its chosen row", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(codeOf(() => resolved({ page: { accent: { light: "#0B57D0", dark: "#8AB4F8" } } }))).toBeUndefined();
  expect(codeOf(() => resolved({ page: { accent: { light: "#B4432C", dark: "#F0A080" } } }))).toBeUndefined();
  // A light yellow is good on the dark page only; a dark blue on the light page only.
  expect(codeOf(() => resolved({ page: { accent: { light: "#E9B04A" } } }))).toBe("accent-contrast");
  expect(codeOf(() => resolved({ page: { accent: { dark: "#E9B04A" } } }))).toBeUndefined();
  expect(codeOf(() => resolved({ page: { accent: { dark: "#0B57D0" } } }))).toBe("accent-contrast");
  // Pure red is 4.6:1 on the dark page, but under 4.5:1 on its chosen row.
  expect(codeOf(() => resolved({ mode: "dark", page: { accent: "#FF0000" } }))).toBe("accent-contrast");
  expect(codeOf(() => resolved({ mode: "light", page: { accent: "#FF0000" } }))).toBe("accent-contrast");
  expect(() => resolved({ mode: "light", page: { accent: "#E9B04A" } })).toThrow(
    "AulaVideo: theme.page.accent.light: #E9B04A is 1.80:1 on the light page; the text of the page needs 4.5:1",
  );
  // A part alone has no page to check: the video that takes it does.
  expect(codeOf(() => m.mergeTheme({ page: { accent: { light: "#FFFF00" } } }))).toBeUndefined();
});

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
  await using run = await videoRun(await nodeEngine());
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
  await using run = await videoRun(await nodeEngine());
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
  await using run = await videoRun(await nodeEngine());
  const wordy: Rule<{ maxWords: number }> = {
    summary: "A paragraph reports its words.",
    options: { maxWords: 45 },
    languages: { "pt-br": { maxWords: 40 }, es: { maxWords: 40 } },
    create: () => ({}),
  };
  const merged = m.mergeTheme(m.theme, { rules: { wordy } }, { rules: { wordy: ["warn", { maxWords: 50 }] } });
  expect(merged.rules["wordy"]?.options).toEqual({ maxWords: 50 });
  expect(merged.rules["wordy"]?.languages).toEqual({ "pt-br": {}, es: {} });
  const later = m.mergeTheme(merged, { rules: { wordy: "error" } });
  expect(later.rules["wordy"]?.options).toEqual({ maxWords: 50 });
  expect(later.rules["wordy"]?.languages).toEqual({ "pt-br": {}, es: {} });
});

test("a rule setting names an id of the theme, and an unknown id is an error with the nearest id", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(codeOf(() => resolved({ rules: { "slow-mov": "off" } }))).toBe("api-error");
  const repositoryTheme: m.ThemePart = { rules: { "slow-move": { options: { factor: 3 }, create: () => ({}) } } };
  const video = videoWith({ rules: { "slow-mov": "off" } });
  if (!isAulaVideo(video)) throw new Error("not a video");
  expect(() => resolveVideo(video, { ...EN, repositoryTheme })).toThrow(
    'unknown rule id "slow-mov"; did you mean "slow-move"?',
  );
});

test("a rule setting checks its severity, options and option types at the complete theme", async () => {
  await using run = await videoRun(await nodeEngine());
  const slowRule: Rule<{ factor: number }> = {
    summary: "A move reports its factor.",
    options: { factor: 3 },
    create: () => ({}),
  };
  const repositoryTheme: m.ThemePart = { rules: { "slow-move": slowRule } };
  const atRoot = (part: m.ThemePart) => {
    const video = videoWith(part);
    if (!isAulaVideo(video)) throw new Error("not a video");
    return resolveVideo(video, { ...EN, repositoryTheme });
  };
  expect(() => atRoot({ rules: { "slow-move": ["warn", { speed: 4 }] } })).toThrow(
    'the rule "slow-move" has no option "speed"; its options are "factor"',
  );
  expect(() => atRoot({ rules: { "slow-move": ["warn", { factor: "4" }] } })).toThrow(
    'the rule "slow-move": the option "factor" must be a number; it is "4"',
  );
  expect(() => atRoot({ rules: { "slow-move": ["warn", { factor: Number.NaN }] } })).toThrow(
    'the rule "slow-move": the option "factor" must be a number; it is null',
  );
  expect(() => videoWith({ rules: { "slow-move": "fatal" } })).toThrow(
    'the rule "slow-move" has the severity "fatal"; give "off", "warn" or "error"',
  );
  expect(() => videoWith({ rules: { "slow-move": 3 } })).toThrow(
    'the rule "slow-move" must be "off", "warn", "error" or [severity, options]',
  );
  expect(() => videoWith({ rules: { "slow-move": ["warn", 4] } })).toThrow(
    'the rule "slow-move": its options must be an object',
  );
  expect(() => videoWith({ rules: [] })).toThrow("theme.rules must be an object of rules by id");
  expect(() => videoWith({ rules: { "slow-move": {} } })).toThrow('theme.rules["slow-move"] is not a rule');
  const noOptions: Rule = { summary: "A rule reports a finding.", options: {}, create: () => ({}) };
  const rootNo = { rules: { "layout-brief": noOptions } };
  expect(() => {
    const video = videoWith({ rules: { "layout-brief": ["warn", { gap: 1 }] } });
    if (!isAulaVideo(video)) throw new Error("not a video");
    return resolveVideo(video, { ...EN, repositoryTheme: rootNo });
  }).toThrow('the rule "layout-brief" has no option "gap"; it has no options');
});
