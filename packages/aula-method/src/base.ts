// The theme of the method (#1402, #1433): `method(config?)` gives the style values of the
// method and its rules, as the theme part a root's `theme.ts` exports as its default. The
// values are the values of `m.theme` today, written here on purpose: the core theme is a fixed
// contract, and the method changes its own copy when it changes its style. The three content
// fields of the theme (`picture.fonts`, `picture.notice`, `narration.lexicon`) are not here: a
// video gives them as its content. A root writes `export default method()` one time, in its
// `theme.ts`, for all its videos.
import { m, type Rule, type ThemePart } from "@beff/aula";

import { rules } from "./rules/index.ts";
import { fastChapter, heldPictureSpeech, longParagraph, narrationWaits, slowMove } from "./rules/clock.ts";
import { heldPictureSays, sparsePictures } from "./rules/story.ts";
import { layoutContrast, layoutOverlap, layoutTiny, pictureTooLarge } from "./rules/layout.ts";

/** A severity of `method({ rules })`, as in ESLint: `"off"` removes the rule, `"warn"` and
 * `"error"` set its severity (`"warning"` and `"error"` in the findings). */
export type MethodSeverity = "off" | "warn" | "error";

/** The setting of one rule: a severity, or `[severity, options]` (an option left out keeps its
 * default). */
export type MethodRuleSetting<Options> =
  | MethodSeverity
  | readonly [severity: MethodSeverity, options?: Partial<Options> | null | undefined];

/** The options of the rule `R`, as its definition declares them. */
type OptionsOf<R> = R extends Rule<infer Options> ? Options : never;

/** The options of a rule that has none: no key, so the editor rejects each option given. */
type NoOptions = { readonly [option: string]: never };

/** The configuration of `method(config)`: each rule id of the method with its setting. The
 * editor completes each id, and checks the options of the rule. */
export interface MethodConfig {
  readonly rules?:
    | {
        readonly "shared-object-play"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "layout-brief"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "layout-tiny"?: MethodRuleSetting<OptionsOf<typeof layoutTiny>> | null | undefined;
        readonly "layout-glyph"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "layout-frame"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "notice-overlap"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "caption-overlap"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "picture-too-large"?: MethodRuleSetting<OptionsOf<typeof pictureTooLarge>> | null | undefined;
        readonly "layout-arrow"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "layout-overlap"?: MethodRuleSetting<OptionsOf<typeof layoutOverlap>> | null | undefined;
        readonly "layout-shape"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "layout-contrast"?: MethodRuleSetting<OptionsOf<typeof layoutContrast>> | null | undefined;
        readonly "embed-no-sentence"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "paragraph-no-move"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "held-picture-says"?: MethodRuleSetting<OptionsOf<typeof heldPictureSays>> | null | undefined;
        readonly "method-no-mechanism"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "method-missing-source"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "no-metaphor"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "sparse-pictures"?: MethodRuleSetting<OptionsOf<typeof sparsePictures>> | null | undefined;
        readonly "slow-move"?: MethodRuleSetting<OptionsOf<typeof slowMove>> | null | undefined;
        readonly "narration-waits"?: MethodRuleSetting<OptionsOf<typeof narrationWaits>> | null | undefined;
        readonly "long-paragraph"?: MethodRuleSetting<OptionsOf<typeof longParagraph>> | null | undefined;
        readonly "held-picture-speech"?: MethodRuleSetting<OptionsOf<typeof heldPictureSpeech>> | null | undefined;
        readonly "fast-chapter"?: MethodRuleSetting<OptionsOf<typeof fastChapter>> | null | undefined;
        readonly "music-same-seed"?: MethodRuleSetting<NoOptions> | null | undefined;
        readonly "music-same-bed"?: MethodRuleSetting<NoOptions> | null | undefined;
      }
    | null
    | undefined;
}

/** The ids of the rules of the method. */
export type MethodRuleId = keyof NonNullable<MethodConfig["rules"]>;

/** The rules of the method by id. */
const BY_ID: ReadonlyMap<string, Rule> = new Map(rules.map((rule) => [rule.id, rule]));

/** Throws at the `method()` call: a wrong configuration of the method is fixed where it is given. */
function fail(message: string): never {
  throw new Error(`method: ${message}`);
}

const isObject = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v != null && !Array.isArray(v);

/** The edit distance of `a` and `b`. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j] ?? 0;
      row[j] = Math.min(above + 1, (row[j - 1] ?? 0) + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length] ?? 0;
}

/** The id of the method nearest to `id` (the first, in the order of `rules`, of the nearest). */
function nearest(id: string): string {
  let best = "";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const rule of rules) {
    const d = distance(id, rule.id);
    if (d < bestDistance) {
      best = rule.id;
      bestDistance = d;
    }
  }
  return best;
}

const SEVERITIES: readonly string[] = ["off", "warn", "error"];

/** The setting of the rule `rule` from the value given for its id: `"off"`, or the severity and
 * the options to lay over the defaults. Throws for a severity that is not one of the three, an
 * option that the rule does not have, or an option value of the wrong type. The rules declare
 * their options with a type and a default value, and no range: a check of an option value is
 * the type of its default (a finite number for each option of the method today), and no more. */
function setting(
  rule: Rule,
  value: unknown,
):
  | "off"
  | {
      readonly severity?: "warning" | "error" | null | undefined;
      readonly options?: Readonly<Record<string, unknown>> | null | undefined;
    } {
  const usage = `give "off", "warn", "error" or [severity, options] for the rule ${JSON.stringify(rule.id)}`;
  let severity: unknown;
  let options: unknown;
  if (typeof value === "string") {
    severity = value;
  } else if (Array.isArray(value)) {
    if (value.length === 0 || value.length > 2) fail(`the rule ${JSON.stringify(rule.id)}: ${usage}`);
    [severity, options] = value;
  } else {
    fail(`the rule ${JSON.stringify(rule.id)} must be "off", "warn", "error" or [severity, options]`);
  }
  if (typeof severity !== "string" || !SEVERITIES.includes(severity)) {
    fail(
      `the rule ${JSON.stringify(rule.id)} has the severity ${JSON.stringify(severity)}; give "off", "warn" or "error"`,
    );
  }
  if (severity === "off") {
    if (options != null) checkOptions(rule, options);
    return "off";
  }
  return {
    severity: severity === "warn" ? "warning" : "error",
    ...(options == null ? {} : { options: checkOptions(rule, options) }),
  };
}

/** The options of `rule` given in a setting, checked against the options that the rule declares
 * (its default values): each key exists, and each value has the type of its default. */
function checkOptions(rule: Rule, given: unknown): Readonly<Record<string, unknown>> {
  const at = `the rule ${JSON.stringify(rule.id)}`;
  if (!isObject(given)) fail(`${at}: its options must be an object`);
  const allowed = Object.keys(rule.options);
  for (const [key, value] of Object.entries(given)) {
    if (!Object.hasOwn(rule.options, key)) {
      fail(
        allowed.length === 0
          ? `${at} has no option ${JSON.stringify(key)}; it has no options`
          : `${at} has no option ${JSON.stringify(key)}; its options are ${allowed.map((k) => JSON.stringify(k)).join(", ")}`,
      );
    }
    const expected = Reflect.get(rule.options, key);
    if (typeof value !== typeof expected || (typeof value === "number" && !Number.isFinite(value))) {
      fail(`${at}: the option ${JSON.stringify(key)} must be a ${typeof expected}; it is ${JSON.stringify(value)}`);
    }
  }
  return given;
}

/** The language defaults of `rule`, without the options that `given` sets: an option given to
 * `method({ rules })` wins for every language. */
function languageDefaults(rule: Rule, given: Readonly<Record<string, unknown>>): Rule["languages"] {
  if (rule.languages == null) return rule.languages;
  const keys = Object.keys(given);
  if (keys.length === 0) return rule.languages;
  return Object.fromEntries(
    Object.entries(rule.languages).map(([language, options]) => {
      if (options == null) return [language, options];
      const rest: Record<string, unknown> = { ...options };
      for (const key of keys) Reflect.deleteProperty(rest, key);
      return [language, rest];
    }),
  );
}

/** `method(config?)`: the base theme of the method. It gives each field of `m.theme` that has a
 * value (all but `picture.fonts`, `picture.notice` and `narration.lexicon`, which are content),
 * with the same values as the core today, and `ruleSet`: the rules of the method, configured
 * by `config.rules` (ESLint-shaped). It throws at the call for an unknown rule id (the message
 * gives the nearest id), a severity that is not `"off"`, `"warn"` or `"error"`, or an option
 * that a rule does not have or that is of the wrong type. */
export function method(config?: MethodConfig | null | undefined): ThemePart {
  const given: unknown = config;
  const configured = new Map<string, ReturnType<typeof setting>>();
  if (given != null) {
    if (!isObject(given)) fail("the config must be an object: method({ rules: { ... } })");
    for (const key of Object.keys(given)) {
      if (key !== "rules") fail(`a config has no field ${JSON.stringify(key)}; give only rules`);
    }
    const byRule: unknown = given["rules"];
    if (byRule != null) {
      if (!isObject(byRule)) fail("the config `rules` must be an object of rule ids");
      for (const [id, value] of Object.entries(byRule)) {
        const rule = BY_ID.get(id);
        if (rule == null) {
          fail(`unknown rule id ${JSON.stringify(id)}; did you mean ${JSON.stringify(nearest(id))}?`);
        }
        configured.set(id, setting(rule, value));
      }
    }
  }
  const finalRules = rules.flatMap((rule): Rule[] => {
    const settingOf = configured.get(rule.id);
    if (settingOf === "off") return [];
    if (settingOf == null || typeof settingOf === "string") return [rule];
    const defaults = settingOf.options == null ? rule.languages : languageDefaults(rule, settingOf.options);
    return [
      {
        ...rule,
        ...(settingOf.severity == null ? {} : { severity: settingOf.severity }),
        ...(settingOf.options == null ? {} : { options: { ...rule.options, ...settingOf.options } }),
        ...(defaults == null ? {} : { languages: defaults }),
      },
    ];
  });
  return {
    mode: "viewer",
    ruleSet: finalRules,
    picture: {
      background: "#0F1318",
      ink: "#FFFFFF",
      heading: "#ECE7DC",
      accent: "#E9B04A",
      docked: "#7E8A96",
      headingSize: 52,
      kickerSize: 28,
      dockedSize: 28,
      numberSize: 28,
      headingFont: "Nunito Sans",
      headingWeight: 700,
      bodyFont: "Nunito Sans",
      bodyWeight: 400,
      monoFont: "JetBrains Mono",
      monoWeight: 400,
      card: m.card,
    },
    narration: { narrator: "aula/aula", paragraphPauseSeconds: 2.0, sentencePauseSeconds: 1.0 },
    captions: { on: true, size: "medium", colors: "white-on-dark" },
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
  };
}
