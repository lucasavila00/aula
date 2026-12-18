// `method(config?)` (#1402): the base theme of the method. With no config it gives the same
// `ruleSet` as `rules` and every field of `m.theme` but the three content fields; with a
// config, "off" removes a rule, "warn"/"error" set its severity, and an option changes one
// limit. A wrong id, severity or option throws at the call.
import { AulaThumbnail, AulaVideo, m, say, type Rule, resolveVideo, videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { method, rules, type MethodConfig } from "../src/index.ts";
import { EN } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The rule `id` of `ruleSet`, or throws. */
const ruleOf = (ruleSet: readonly Rule[], id: string): Rule => {
  const found = ruleSet.find((each) => each.id === id);
  if (found == null) throw new Error(`no rule ${id}`);
  return found;
};

/** `method` with a config from JavaScript with no types. */
const methodOf = (config: unknown): ReturnType<typeof method> =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a config from JavaScript, with no types
  Reflect.apply(method, undefined, [config]) as ReturnType<typeof method>;

test("method() with no config gives the same ruleSet as rules, in the same order", async () => {
  await using run = await videoRun(await nodeEngine());
  const part = method();
  expect(part.ruleSet).toEqual(rules);
  expect(part.ruleSet?.map((rule) => rule.id)).toEqual(rules.map((rule) => rule.id));
  for (const [i, rule] of (part.ruleSet ?? []).entries()) expect(rule).toBe(rules[i]);
});

test("method() gives every field of m.theme but picture.fonts, picture.notice, narration.lexicon and the music track, with the same values", async () => {
  await using run = await videoRun(await nodeEngine());
  const part = method();
  expect(part.mode).toBe(m.theme.mode);
  // The music track has no default: each root gives its own (#1629).
  expect(Object.keys(part).toSorted()).toEqual(
    Object.keys(m.theme)
      .filter((group) => group !== "music")
      .toSorted(),
  );
  expect(Object.keys(part.picture ?? {}).toSorted()).toEqual(
    Object.keys(m.theme.picture)
      .filter((field) => field !== "fonts" && field !== "notice")
      .toSorted(),
  );
  for (const [field, value] of Object.entries(m.theme.picture)) {
    if (field === "fonts" || field === "notice") continue;
    expect(Reflect.get(part.picture ?? {}, field)).toEqual(value);
  }
  expect(Object.keys(part.narration ?? {}).toSorted()).toEqual(
    Object.keys(m.theme.narration)
      .filter((field) => field !== "lexicon")
      .toSorted(),
  );
  expect(part.narration?.narrator).toBe(m.theme.narration.narrator);
  expect(part.narration?.paragraphPauseSeconds).toBe(m.theme.narration.paragraphPauseSeconds);
  expect(part.narration?.sentencePauseSeconds).toBe(m.theme.narration.sentencePauseSeconds);
  expect(part.captions).toEqual(m.theme.captions);
  expect(part.page).toEqual(m.theme.page);
  // With the base over the core, each style field comes from the base: the complete theme is
  // the core theme with the rules of the method, and nothing else changes.
  expect(m.mergeTheme(m.theme, part)).toEqual({ ...m.theme, ruleSet: rules });
});

test("method() as the theme of a root applies under a video's theme part (#1433)", async () => {
  await using run = await videoRun(await nodeEngine());
  const part = method();
  const video = resolveVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "v",
      title: say`V`,
      music: false,
      theme: { picture: { ink: "#000000" } },
      chapters: [],
    }),
    { ...EN, rootTheme: part },
  );
  expect(video.theme.ruleSet).toEqual(rules);
  expect(video.theme.picture.ink).toBe("#000000");
  expect(video.theme.picture.background).toBe(m.theme.picture.background);
});

test("the method gives the limits of pt-BR and es in the rule definitions, and a configured option wins for every language", async () => {
  await using run = await videoRun(await nodeEngine());
  const defaults = method().ruleSet ?? [];
  expect(ruleOf(defaults, "fast-chapter").languages).toEqual({
    "pt-br": { maxWordsAMinute: 165 },
    es: { maxWordsAMinute: 165 },
  });
  expect(ruleOf(defaults, "long-paragraph").languages).toEqual({
    "pt-br": { maxWords: 40 },
    es: { maxWords: 40 },
  });
  const configured =
    method({
      rules: {
        "fast-chapter": ["warn", { maxWordsAMinute: 180 }],
        "long-paragraph": "warn",
      },
    }).ruleSet ?? [];
  const fast = ruleOf(configured, "fast-chapter");
  expect(fast.options).toEqual({ maxWordsAMinute: 180 });
  expect(fast.languages?.["pt-br"]).toEqual({});
  expect(fast.languages?.es).toEqual({});
  expect(ruleOf(configured, "long-paragraph").languages).toEqual({
    "pt-br": { maxWords: 40 },
    es: { maxWords: 40 },
  });
});

test('method({ rules }): "off" removes a rule, "warn"/"error" set the severity, an option changes one limit', async () => {
  await using run = await videoRun(await nodeEngine());
  const part = method({
    rules: {
      "music-same-bed": "off",
      "layout-overlap": "error",
      "layout-glyph": "warn",
      "slow-move": ["warn", { factor: 4 }],
      "fast-chapter": ["error", { maxWordsAMinute: 165 }],
    },
  });
  const ruleSet = part.ruleSet ?? [];
  expect(ruleSet.map((rule) => rule.id)).not.toContain("music-same-bed");
  expect(ruleSet).toHaveLength(rules.length - 1);
  expect(ruleOf(ruleSet, "layout-overlap").severity).toBe("error");
  expect(ruleOf(ruleSet, "layout-glyph").severity).toBe("warning");
  const slow = ruleOf(ruleSet, "slow-move");
  expect(slow.severity).toBe("warning");
  expect(slow.options).toEqual({ factor: 4 });
  const fast = ruleOf(ruleSet, "fast-chapter");
  expect(fast.severity).toBe("error");
  expect(fast.options).toEqual({ maxWordsAMinute: 165 });
  // A rule with no setting keeps its object, its severity and its options.
  expect(ruleOf(ruleSet, "layout-tiny")).toBe(rules.find((rule) => rule.id === "layout-tiny"));
  expect(ruleOf(ruleSet, "layout-tiny").options).toEqual({ minFontSize: 28 });
});

test("method({ rules }) throws for a wrong id (naming the nearest), severity or option", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(() => methodOf({ rules: { "slow-mov": "off" } })).toThrow(
    'method: unknown rule id "slow-mov"; did you mean "slow-move"?',
  );
  expect(() => methodOf({ rules: { "slow-move": "fatal" } })).toThrow(
    'method: the rule "slow-move" has the severity "fatal"; give "off", "warn" or "error"',
  );
  expect(() => methodOf({ rules: { "slow-move": ["warn", { speed: 4 }] } })).toThrow(
    'method: the rule "slow-move" has no option "speed"; its options are "factor"',
  );
  expect(() => methodOf({ rules: { "layout-brief": ["warn", { gap: 1 }] } })).toThrow(
    'method: the rule "layout-brief" has no option "gap"; it has no options',
  );
  expect(() => methodOf({ rules: { "slow-move": ["warn", { factor: "4" }] } })).toThrow(
    'method: the rule "slow-move": the option "factor" must be a number; it is "4"',
  );
  expect(() => methodOf({ rules: { "slow-move": ["warn", { factor: Number.NaN }] } })).toThrow(
    'method: the rule "slow-move": the option "factor" must be a number; it is null',
  );
  expect(() => methodOf({ rules: { "slow-move": 3 } })).toThrow(
    'method: the rule "slow-move" must be "off", "warn", "error" or [severity, options]',
  );
  expect(() => methodOf({ rulez: {} })).toThrow('method: a config has no field "rulez"; give only rules');
});

test("the type of the config completes each id with its options, and rejects another id, severity or option", async () => {
  await using run = await videoRun(await nodeEngine());
  const config: MethodConfig = {
    rules: {
      "slow-move": ["warn", { factor: 4 }],
      "layout-overlap": "error",
      "music-same-bed": "off",
    },
  };
  expect(method(config).ruleSet).toHaveLength(rules.length - 1);
  // @ts-expect-error an id the method does not have
  expect(() => method({ rules: { "slow-mov": "off" } })).toThrow('method: unknown rule id "slow-mov"');
  // @ts-expect-error a severity that is not "off", "warn" or "error"
  expect(() => method({ rules: { "slow-move": "fatal" } })).toThrow('method: the rule "slow-move" has the severity');
  // @ts-expect-error an option that "slow-move" does not have
  expect(() => method({ rules: { "slow-move": ["warn", { speed: 4 }] } })).toThrow(
    'method: the rule "slow-move" has no option "speed"',
  );
  // @ts-expect-error an option of the wrong type
  expect(() => method({ rules: { "slow-move": ["warn", { factor: "4" }] } })).toThrow(
    'method: the rule "slow-move": the option "factor" must be a number',
  );
});
