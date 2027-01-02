// The theme (#1157): the house style of a video, all that a kit exports and a playlist shares. The
// complete default theme (`m.theme`), the part that a kit, a playlist and a video give
// (`m.ThemePart`), the one rule that lays the parts over each other (`m.mergeTheme`), and the
// check of a part.
import {
  isAsset,
  notAsset,
  type Color,
  type Diagnostic,
  type Lexicon,
  AulaError,
  DEFAULT_NARRATION,
  DEFAULT_TRACK,
  DEFAULT_VOICES,
  checkKeys,
  checkReading,
  fault,
  isObject,
  runUserCode,
  TRACKS,
} from "aula-engine";
import { card } from "./card.ts";
import { type Card, checkPause, type Notice, type Weight, weightNumber } from "./engine.ts";
import type { Rule, RuleOptions, RuleSeverity, RuleSetting } from "./rules.ts";
import type { FontFile } from "./video.ts";

/** A track of aula's music. `aula music` lists the tracks, with the key, the tempo and the mood of each one. A bed is one take
 * of each instrument of one track. */
export type Track = (typeof TRACKS)[number];

/** The house style of a video: what the engine draws (`picture`), what the narrator speaks
 * (`narration`), and the captions of the player (`captions`). `m.theme` is
 * the complete default; a kit, a playlist and a video each give a part (`ThemePart`). The card reads
 * the complete theme of the video (`Heading.theme`). The theme
 * does not change the page around the picture. */
/** The captions group of a theme: the defaults of the captions of the player. */
export interface Captions {
  /** Whether the player shows the captions. */
  on: boolean;
  /** The size of the captions. */
  size: "small" | "medium" | "large";
  /** The colours of the text of the captions and of the box behind it: a preset, each with good
   * contrast. White text or yellow text, on a dark box. */
  colors: "white-on-dark" | "yellow-on-dark";
}

export interface Theme {
  /** The style rules of `aula check`: each key is the id of a rule (the code of its findings),
   * and the rule reads the facts of the video and reports its findings. `m.theme` has none: the
   * core holds no style rule. A base theme gives them, as `method` of `@beff/aula-method` does. A
   * part that gives `rules` adds its rules and settings to the parts before it: for one id, a
   * later rule replaces the rule and its settings, and a later setting changes its severity and
   * options. */
  rules: Readonly<Record<string, Rule>>;
  /** What the engine draws: the frame, the cards (that of the intro and those of the chapters), the notice
   * and the fonts of the texts. The same in the player and in the export. */
  picture: {
    /** The colour of the frame. */
    background: Color;
    /** The colour of a text and a shape that gives none (`m.Text`, `m.MathTex`, `m.Line`,
     * `m.Square`, `m.Arrow`, …): white by default. A colour given on the call wins. A light
     * `background` needs a dark ink. */
    ink: Color;
    /** The big heading of the card. */
    heading: Color;
    /** The kicker of the card: "Chapter 2". */
    accent: Color;
    /** The notice. */
    noticeColor: Color;
    /** The font size of the big heading. */
    headingSize: number;
    /** The font size of the kicker above it. */
    kickerSize: number;
    /** The font size of the notice. */
    noticeSize: number;
    /** The font family of the heading role: the big heading of the cards, and each text with `role: "heading"`. A family of `fonts` or a built-in family: `"Nunito Sans"`
     * (the house font) or `"JetBrains Mono"`. */
    headingFont: string;
    /** The weight of the heading role (a Pango name or 1 to 1000): the weight of a heading text
     * that gives none. The family needs a face of it. */
    headingWeight: Weight;
    /** The font family of the body role: the family of every text that gives no `font` and no
     * other role (each `m.Text`, `m.MarkupText`, `m.Paragraph`, `m.DecimalNumber`, the text parts
     * of `m.Tex` and `m.MathTex`, the kicker and the notice). */
    bodyFont: string;
    /** The weight of the body role. */
    bodyWeight: Weight;
    /** The font family of the mono role: the family of `m.Code`, of `\texttt` in `m.Tex`, and of
     * `font: "Monospace"`. */
    monoFont: string;
    /** The weight of the mono role. */
    monoWeight: Weight;
    /** The font files: one file for each face of a family. A text uses a family by its name
     * (`m.Text("…", { font: "Poppins", weight: m.BOLD })`), and the role fonts name families
     * too. Each file is an imported file: `import bold from "./fonts/Poppins-Bold.ttf"`. */
    fonts: readonly FontFile[];
    /** The card of each chapter and of the intro: the one
     * component that aula calls. */
    card: Card;
    /** The notice of the video: a short text that says who can see it, such as
     * `"Confidential — do not share"`, or `false` for no notice (the default). It shows on every
     * frame, the cards too, in the notice band 0.4 units high at the bottom edge of the
     * frame, in `noticeColor` at `noticeSize`. Every video reserves the band, with or
     * without a notice: the content stays above it, `toEdge` and `toCorner` take its top as the
     * bottom edge, and `aula check` warns at content in it (`notice-overlap`). A non-commercial
     * voice puts its notice before this one when it speaks the video (`run-notice`); `false`
     * removes only the notice of the video. The pages of the video show the notice too. In the
     * part of a video, `false` removes the notice of its playlist. */
    notice: Notice;
  };
  /** What the narrator speaks. The same in the player and in the export. */
  narration: {
    /** The initial narrator. The player and export can select another voice. */
    narrator: string;
    /** The prebuilt voices: aula-cloud, or `aula build --prebuilt`, makes their speech before playback.
     * Defaults to the initial narrator. */
    prebuiltVoices?: readonly string[] | null | undefined;
    /** Whether the narrator speaks the title of the video, on its card. With `false`, the card shows the title in silence. */
    speakTitle: boolean;
    /** Whether the narrator speaks the heading of each chapter, on its card. With `false`, the card shows the heading in
     * silence, the music rises under it, and the card stays as long as the voice of aula needs to say it. */
    speakHeadings: boolean;
    /** Seconds from the last sound of a paragraph to the first sound of the next paragraph of
     * the chapter: 0.35 or more. The pause is longer only when the narration waits for a move. A
     * paragraph can have its own `paragraphPauseSeconds` in place of this one. */
    paragraphPauseSeconds: number;
    /** Seconds from the last sound of a sentence to the first sound of the next sentence of the
     * paragraph: 0.35 or more. */
    sentencePauseSeconds: number;
    /** The words that have one reading in all of the video:
     * `{ GB: { ipa: "ˈɡɹeɪt ˈbɹɪtən" }, nginx: { ipa: "ˈɛndʒɪn ˈɛks" } }`.
     * Each key is a written word, and each value is the reading (as for `pronounce`) that the
     * voices speak at each use of the word in a `say`, in the title and in a heading. The match is the whole word,
     * with marks around it and a possessive `'s`, in the same case; a key that starts with a
     * lowercase letter also matches the word with a capital first letter. `pronounce` comes
     * first, and aula's own lexicon and the G2P come after it. */
    lexicon: Lexicon;
  };
  /** The captions of the player: the default of each caption setting of a viewer. */
  captions: Captions;
  /** The music bed of the video (`music` of `aula.json`). */
  music: {
    /** The track of the bed: one of `TRACKS`. `m.theme` gives `"major-107"`, and that default
     * never changes, so the music of a video changes only when its theme names another track. The
     * seed of the video picks the takes of the track. The track is fixed when the video is built:
     * the player has no setting for it. */
    track: Track;
  };
}

/** The groups of fields of a theme. */
export type ThemeGroup = Exclude<keyof Theme, "rules">;

/** A part of a theme: each group and each field is optional, and `null` is the same as a missing key. A
 * kit exports one, and a project and a playlist give one (`theme` of `aula.json`), and a video gives one
 * (`theme` of `aula.json`). */
export type ThemePart = {
  readonly rules?:
    | {
        readonly [Id in keyof RuleOptions]?: Rule | RuleSetting<RuleOptions[Id]> | null | undefined;
      }
    | null
    | undefined;
} & {
  readonly [G in ThemeGroup]?:
    | {
        readonly [F in keyof Theme[G]]?: Theme[G][F] | null | undefined;
      }
    | null
    | undefined;
};

/** The default theme: light text on a dark frame with an amber accent,
 * the house font, the default card, the default voice of English, and the captions on, white on dark.
 * Its music track is `"major-107"`. */
export const theme: Theme = {
  rules: {},
  picture: {
    background: "#0F1318",
    ink: "#FFFFFF",
    heading: "#ECE7DC",
    accent: "#E9B04A",
    noticeColor: "#7E8A96",
    headingSize: 52,
    kickerSize: 28,
    noticeSize: 28,
    headingFont: "Nunito Sans",
    headingWeight: 700,
    bodyFont: "Nunito Sans",
    bodyWeight: 400,
    monoFont: "JetBrains Mono",
    monoWeight: 400,
    fonts: [],
    card,
    notice: false,
  },
  narration: {
    narrator: DEFAULT_VOICES.en,
    ...DEFAULT_NARRATION,
    lexicon: {},
  },
  captions: { on: true, size: "medium", colors: "white-on-dark" },
  music: { track: DEFAULT_TRACK },
};

/** The check of one field of a part: it throws when `value` (from JavaScript with no types) is
 * not a value of the field. `at` names the field (`m.mergeTheme: theme.picture.fonts`). */
type FieldCheck = (at: string, value: unknown, call: Error) => void;

const color: FieldCheck = (at, value) => {
  if (typeof value !== "string") fault(`${at} must be a colour string`, 'a colour such as "#0F1318"');
};

const hexColor: FieldCheck = (at, value) => {
  if (typeof value !== "string" || !/^#[0-9A-Fa-f]{6}$/.test(value)) {
    fault(`${at} must be a colour "#RRGGBB"; it is ${JSON.stringify(value)}`, 'a colour such as "#1E2630"');
  }
};

const fontSize: FieldCheck = (at, value) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    fault(`${at} must be a font size, a number above 0`, "a size such as 24");
  }
};

const family: FieldCheck = (at, value) => {
  if (typeof value !== "string" || value.trim() === "") {
    fault(`${at} must be the name of a font family`, '"Nunito Sans", "JetBrains Mono" or a family of the fonts');
  }
};

const weight: FieldCheck = (at, value) => {
  if (typeof value !== "string" && typeof value !== "number") fault(`${at} must be a Pango name or a number`);
  weightNumber(at, value);
};

/** The keys of a font file. */
const FONT_FIELDS: { readonly [F in keyof FontFile]-?: true } = { family: true, file: true, weight: true, style: true };

const fonts: FieldCheck = (at, value, call) => {
  const usage = 'import bold from "./fonts/Poppins-Bold.ttf"; fonts: [{ family: "Poppins", weight: 700, file: bold }]';
  if (!Array.isArray(value)) fault(`${at} must be a list`, usage);
  for (const [i, font] of (value as readonly unknown[]).entries()) {
    const here = `${at}[${String(i)}]`;
    if (isObject(font)) checkKeys(here, font, FONT_FIELDS);
    const field = (key: string): unknown => (isObject(font) ? Reflect.get(font, key) : undefined);
    const name = field("family");
    const file = field("file");
    const w = field("weight");
    const style = field("style");
    if (typeof name !== "string" || name.trim() === "") fault(`${here}: family must be a name`, usage);
    if (!isAsset(file)) {
      const { message, hint } = notAsset(`${here}.file`, file);
      fault(message, hint);
    }
    if (w != null) weight(`${here}.weight`, w, call);
    if (style != null && style !== "normal" && style !== "italic") {
      fault(`${here}: style must be "normal" or "italic"`, usage);
    }
  }
};

const component: FieldCheck = (at, value) => {
  if (typeof value !== "function") fault(`${at} must be a function (s, heading) => void`, "card: m.card");
};

const notice: FieldCheck = (at, value) => {
  if (value === false) return;
  const usage = 'notice: "Confidential — do not share", or notice: false for no notice';
  if (typeof value !== "string") fault(`${at} must be a string or false`, usage);
  if (value.trim() === "" || /[\r\n]/.test(value)) fault(`${at}: the text must be one line that is not empty`, usage);
};

/** A narrator is a voice id: a theme is checked where it is written, with no run. The
 * initial narrator is data of the video; `aula check` checks it against the voices of aula and the
 * language of the video. */
const narrator: FieldCheck = (at, value) => {
  if (typeof value !== "string") fault(`${at} must be a voice id`, 'narration: { narrator: "aula/george" }');
};

/** The tracks, for a hint. */
const trackList = TRACKS.map((t) => JSON.stringify(t)).join(", ");

const track: FieldCheck = (at, value, call) => {
  if ((TRACKS as readonly unknown[]).includes(value)) return;
  throw new AulaError(
    {
      severity: "error",
      code: "track-unknown",
      message: `${at}: ${JSON.stringify(value)} is not a track of aula's music`,
      hint: `give one of the tracks: ${trackList}`,
      stack: [],
      related: [],
    },
    call,
  );
};

const lexicon: FieldCheck = (at, value) => {
  if (!isObject(value)) fault(`${at} must be an object of words`, 'lexicon: { GB: { ipa: "ˈɡɹeɪt ˈbɹɪtən" } }');
  for (const [word, reading] of Object.entries(value)) checkReading(`${at}[${JSON.stringify(word)}]`, reading);
};

/** The check of a field whose value is one of `options`. */
const oneOf =
  (options: readonly unknown[]): FieldCheck =>
  (at, value) => {
    if (!options.includes(value)) {
      fault(`${at} must be ${options.map((o) => JSON.stringify(o)).join(" or ")}; it is ${JSON.stringify(value)}`);
    }
  };

/** The check of each field of each group: the groups and the fields of a theme are the keys of this table. */
const checks: { readonly [G in ThemeGroup]: { readonly [F in keyof Theme[G]]-?: FieldCheck } } = {
  picture: {
    background: hexColor,
    ink: hexColor,
    heading: color,
    accent: color,
    noticeColor: color,
    headingSize: fontSize,
    kickerSize: fontSize,
    noticeSize: fontSize,
    headingFont: family,
    headingWeight: weight,
    bodyFont: family,
    bodyWeight: weight,
    monoFont: family,
    monoWeight: weight,
    fonts,
    card: component,
    notice,
  },
  narration: {
    narrator,
    prebuiltVoices: (at, value, call) => {
      if (!Array.isArray(value))
        fault(`${at} must be a list of voice ids`, 'narration: { prebuiltVoices: ["aula/george"] }');
      for (const [index, id] of value.entries()) narrator(`${at}[${index}]`, id, call);
    },
    speakTitle: oneOf([true, false]),
    speakHeadings: oneOf([true, false]),
    paragraphPauseSeconds: checkPause,
    sentencePauseSeconds: checkPause,
    lexicon,
  },
  captions: {
    on: oneOf([true, false]),
    size: oneOf(["small", "medium", "large"]),
    colors: oneOf(["white-on-dark", "yellow-on-dark"]),
  },
  music: { track },
};

/** True for one of the three severities of a rule. */
const isSeverity = (v: unknown): v is RuleSeverity => v === "off" || v === "warn" || v === "error";

/** True for a rule: an object of its `options` and its `create` function. */
export const isRule = (v: unknown): v is Rule =>
  isObject(v) && isObject(Reflect.get(v, "options")) && typeof Reflect.get(v, "create") === "function";

/** The setting of one rule: its severity and the options it gives. */
interface RuleSettingValue {
  readonly severity: RuleSeverity;
  readonly options?: Readonly<Record<string, unknown>> | null | undefined;
}

/** The setting of one rule from its value in a theme part: its severity and the options it gives.
 * Throws for a wrong shape or severity, or options that are not an object. */
function settingOf(at: string, id: string, value: unknown): RuleSettingValue {
  const rule = `the rule ${JSON.stringify(id)}`;
  const usage = `give "off", "warn", "error" or [severity, options] for the rule ${JSON.stringify(id)}`;
  let severity: unknown;
  let options: unknown;
  if (typeof value === "string") {
    severity = value;
  } else if (Array.isArray(value)) {
    if (value.length === 0 || value.length > 2) fault(`${at}: ${rule}: ${usage}`);
    [severity, options] = value;
  } else {
    fault(`${at}: ${rule} must be "off", "warn", "error" or [severity, options]`);
  }
  if (!isSeverity(severity)) {
    fault(`${at}: ${rule} has the severity ${JSON.stringify(severity)}; give "off", "warn" or "error"`);
  }
  return {
    severity,
    ...(options == null ? {} : { options: optionsOf(`${at}: ${rule}`, options) }),
  };
}

/** The options `given` of the rule that `where` names. Throws when they are not an object. */
function optionsOf(where: string, given: unknown): Readonly<Record<string, unknown>> {
  if (!isObject(given)) fault(`${where}: its options must be an object`);
  return given;
}

/** The options `given` of `rule`, in a setting or for a language, checked against the options that the rule declares
 * (its default values): they are an object, each key exists, and each value has the type of its default. */
function checkOptions(at: string, id: string, rule: Rule, given: unknown): Readonly<Record<string, unknown>> {
  const where = `${at}: the rule ${JSON.stringify(id)}`;
  const allowed = Object.keys(rule.options);
  const options = optionsOf(where, given);
  for (const [key, value] of Object.entries(options)) {
    if (!Object.hasOwn(rule.options, key)) {
      fault(
        allowed.length === 0
          ? `${where} has no option ${JSON.stringify(key)}; it has no options`
          : `${where} has no option ${JSON.stringify(key)}; its options are ${allowed.map((k) => JSON.stringify(k)).join(", ")}`,
      );
    }
    const expected = Reflect.get(rule.options, key);
    if (typeof value !== typeof expected || (typeof value === "number" && !Number.isFinite(value))) {
      fault(`${where}: the option ${JSON.stringify(key)} must be a ${typeof expected}; it is ${JSON.stringify(value)}`);
    }
  }
  return options;
}

/** The language defaults of `rule`, without the options that `given` sets: an option set in the
 * theme wins for every language. */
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

/** A rule with `setting` folded into it: its severity wins, and its options go over the options of
 * the rule. Checks the options that it gives. */
function foldSetting(at: string, id: string, rule: Rule, setting: RuleSettingValue): Rule {
  const options = setting.options == null ? undefined : checkOptions(at, id, rule, setting.options);
  const languages = setting.options == null ? undefined : languageDefaults(rule, setting.options);
  return {
    ...rule,
    severity: setting.severity,
    ...(options == null ? {} : { options: { ...rule.options, ...options } }),
    ...(languages == null ? {} : { languages }),
  };
}

/** Two settings of an id without a rule yet: the later severity wins, and its options go over the
 * options of the earlier one. */
function mergeSettings(earlier: RuleSettingValue, later: RuleSettingValue): RuleSettingValue {
  if (earlier.options == null && later.options == null) return { severity: later.severity };
  return {
    severity: later.severity,
    options: { ...earlier.options, ...later.options },
  };
}

/** The keys of a rule. */
const RULE_FIELDS: { readonly [F in keyof Rule]-?: true } = {
  summary: true,
  severity: true,
  options: true,
  languages: true,
  create: true,
};

/** The check of `rules`: a record from a rule id to a rule, one of the three severities, or
 * `[severity, options]`. */
const rules: FieldCheck = (at, value) => {
  const usage =
    'rules: { "my-rule": { options: {}, create: (options) => ({ play(stage, report) {} }) }, "other-rule": "off" }';
  if (!isObject(value)) fault(`${at} must be an object of rules by id`, usage);
  for (const [id, entry] of Object.entries(value)) {
    if (isRule(entry)) {
      const here = `${at}[${JSON.stringify(id)}]`;
      checkKeys(here, entry, RULE_FIELDS);
      const languages: unknown = entry.languages;
      if (languages != null) {
        if (!isObject(languages)) fault(`${here}.languages must be an object of options by language`, usage);
        checkKeys(`${here}.languages`, languages, DEFAULT_VOICES);
        for (const [language, options] of Object.entries(languages)) {
          checkOptions(`${here}.languages[${JSON.stringify(language)}]`, id, entry, options);
        }
      }
      const severity: unknown = Reflect.get(entry, "severity");
      if (severity != null && !isSeverity(severity)) {
        fault(
          `${at}: the rule ${JSON.stringify(id)} has the severity ${JSON.stringify(severity)}; give "off", "warn" or "error"`,
        );
      }
      continue;
    }
    if (isObject(entry)) fault(`${at}[${JSON.stringify(id)}] is not a rule`, usage);
    settingOf(at, id, entry);
  }
};

/** `value` without the keys that are `null` or `undefined`, at each depth. A value with no such key is the same value. */
function withoutMissing(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(withoutMissing);
    return items.some((item, i) => item !== value[i]) ? items : value;
  }
  if (!isObject(value)) return value;
  const given: Record<string, unknown> = { ...value };
  let changed = false;
  for (const [key, old] of Object.entries(value)) {
    const now = withoutMissing(old);
    if (now === old && old != null) continue;
    changed = true;
    if (now == null) Reflect.deleteProperty(given, key);
    else given[key] = now;
  }
  return changed ? given : value;
}

/** `part` (from JavaScript with no types) as a part of a theme, without its missing keys: a theme reads `null` and
 * `undefined` as a key that is not there, at each depth, and only here. Throws at the call `call` for a group or a field
 * that a theme does not have, or a value that is not a value of its field. The messages name the part `theme`, after `at`. */
function readThemePart(at: string, part: unknown, call: Error): ThemePart {
  const read = withoutMissing(part) ?? {};
  checkThemePart(at, read, call);
  return read;
}

/** The check of `readThemePart`. */
function checkThemePart(at: string, part: unknown, call: Error): void {
  const usage = `theme: { picture: { background: "#0F1318" }, narration: { narrator: "aula/george" } }`;
  if (!isObject(part)) fault(`${at}the theme must be an object of groups`, usage);
  const table: Readonly<Record<string, Readonly<Record<string, FieldCheck>>>> = checks;
  checkKeys(`${at}theme`, part, { rules: true, ...checks });
  for (const [group, fields] of Object.entries(part)) {
    if (group === "rules") {
      rules(`${at}theme.rules`, fields, call);
      continue;
    }
    const fieldChecks = table[group] ?? {};
    if (!isObject(fields)) fault(`${at}theme.${group} must be an object of fields`, usage);
    checkKeys(`${at}theme.${group}`, fields, fieldChecks);
    for (const [fieldName, value] of Object.entries(fields)) {
      fieldChecks[fieldName]?.(`${at}theme.${group}.${fieldName}`, value, call);
    }
  }
}

/** The problems of `part` (from JavaScript with no types) as a part of a theme, as diagnostics:
 * empty when `part` is a valid part (or absent). The messages do not name the file of the part. */
export function themePartProblems(part: unknown): Diagnostic[] {
  const checked = runUserCode(() => {
    readThemePart("", part, new Error("theme"));
  });
  if (checked._tag === "Right") return [];
  if (checked.left instanceof AulaError) return [checked.left.diagnostic];
  throw checked.left;
}

/** The face of a font file: family, weight and style. */
const faceOf = (font: FontFile): string =>
  JSON.stringify([
    font.family.toLowerCase(),
    font.weight == null ? null : weightNumber("fonts", font.weight),
    font.style ?? "normal",
  ]);

/** The font files of `later` added to `earlier`: for one face, the file of `later` wins. */
function addFonts(earlier: readonly FontFile[] | undefined | null, later: readonly FontFile[]): readonly FontFile[] {
  const faces = new Set(later.map(faceOf));
  return [...(earlier ?? []).filter((font) => !faces.has(faceOf(font))), ...later];
}

/** The parts laid over each other, in order: for each field, the last part that gives it wins. `null` gives nothing.
 * The font files (`picture.fonts`), the words (`narration.lexicon`) and the rules
 * (`rules`) add up: for one family, weight and style the last file wins, for one word the last
 * reading, and for one rule id the parts are applied in order. A later rule replaces the rule and
 * its settings. A later setting changes the severity and lays its options over the options before
 * them and the defaults of the rule. The rules stay in the order in which their ids first appear.
 * With `m.theme` first, the result is a complete theme. Its place is the
 * `theme.ts` of a project: `export default m.mergeTheme(method, theme)`, with the theme of a kit. */
export function mergeTheme(base: Theme, ...parts: readonly ThemePart[]): Theme;
export function mergeTheme(...parts: readonly ThemePart[]): ThemePart;
export function mergeTheme(...parts: readonly (Theme | ThemePart)[]): Theme | ThemePart {
  return merge("m.mergeTheme: ", parts, new Error("m.mergeTheme"));
}

/** A part of the theme of a video, and its module. */
export interface ThemeFile {
  /** The path of the module, from the folder of `aula.json`. */
  readonly id: string;
  readonly part: ThemePart;
}

/** The parts of `files` laid over `base`, in order (`mergeTheme`). The error of a part is in its file. */
export function mergeThemeFiles(base: Theme, files: readonly ThemeFile[]): Theme {
  let merged = base;
  for (const { id, part } of files) {
    const made = runUserCode(() => merge("", [merged, part], new Error("theme")));
    if (made._tag === "Left") {
      if (!(made.left instanceof AulaError)) throw made.left;
      throw new AulaError(made.left.diagnostic, null, { id, line: 1, col: 0 });
    }
    merged = made.right;
  }
  return merged;
}

/** `mergeTheme`. The messages start with `at`, and an error is at the call `call`. */
function merge(at: string, parts: readonly [Theme, ...ThemePart[]], call: Error): Theme;
function merge(at: string, parts: readonly (Theme | ThemePart)[], call: Error): Theme | ThemePart;
function merge(at: string, parts: readonly (Theme | ThemePart)[], call: Error): Theme | ThemePart {
  const merged: Record<string, Record<string, unknown>> = {};
  const byId = new Map<string, Rule | RuleSettingValue>();
  let withRules = false;
  let files: readonly FontFile[] | undefined | null;
  let words: Lexicon | undefined | null;
  for (const given of parts) {
    const part = readThemePart(at, given, call);
    const { rules: partRules, ...groups } = part;
    if (partRules != null) {
      withRules = true;
      for (const [id, entry] of Object.entries(partRules)) {
        if (isRule(entry)) {
          byId.set(id, entry);
          continue;
        }
        const setting = settingOf(`${at}theme.rules`, id, entry);
        const prior = byId.get(id);
        if (prior != null && isRule(prior)) byId.set(id, foldSetting(`${at}theme.rules`, id, prior, setting));
        else if (prior != null) byId.set(id, mergeSettings(prior, setting));
        else byId.set(id, setting);
      }
    }
    for (const [group, fields] of Object.entries(groups)) {
      Object.assign((merged[group] ??= {}), fields);
    }
    if (part.picture?.fonts != null) files = addFonts(files, part.picture.fonts);
    if (part.narration?.lexicon != null) words = { ...words, ...part.narration.lexicon };
  }
  if (files != null) Object.assign((merged["picture"] ??= {}), { fonts: files });
  if (words != null) Object.assign((merged["narration"] ??= {}), { lexicon: words });
  const mergedRules = Object.fromEntries(
    [...byId].map(([id, value]) => [
      id,
      isRule(value) ? value : value.options == null ? value.severity : [value.severity, value.options],
    ]),
  );
  return withRules ? { rules: mergedRules, ...merged } : merged;
}
