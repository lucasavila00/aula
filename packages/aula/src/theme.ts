// The theme (#1157): the house style of a video, all that a kit exports and a series shares. The
// complete default theme (`m.theme`), the part that a kit, a series and a video give
// (`m.ThemePart`), the one rule that lays the parts over each other (`m.mergeTheme`), and the
// check of a part.
import { engine, runDefaultVoice } from "./run-engine.ts";
import {
  isAsset,
  notAsset,
  type Color,
  type Diagnostic,
  type Lexicon,
  AulaError,
  fault,
  PAGE_TOKENS,
  runUserCode,
} from "aula-engine";
import { card } from "./card.ts";
import { type Card, type Notice, type Weight, weightNumber } from "./engine.ts";
import type { Rule, RuleOptions, RuleSeverity, RuleSetting } from "./rules.ts";
import type { FontFile } from "./video.ts";

/** The tracks of aula's music: the ids of the tracks of the stem library (aula-ost), each
 * with its own key, tempo and chords. A bed is one take of each instrument of one track. */
export const TRACKS = ["minor-94", "major-107", "major-125"] as const;

/** A track of aula's music: `"minor-94"` (E minor, 93.75 BPM), `"major-107"` (D major,
 * 107.14 BPM) or `"major-125"` (F major, 125 BPM). */
export type Track = (typeof TRACKS)[number];

/** A mode of the page: light or dark. */
export type Mode = "light" | "dark";

/** A colour of the page in both modes: the colour in the light mode and in the dark mode. */
export interface ColorPair {
  light: Color;
  dark: Color;
}

/** A colour of a part of a theme: a pair, or the colour of one mode (`{ dark: "#8AB4F8" }`, merged
 * over the other mode of the parts before it). In a part that forces a mode (`mode: "light"`), a
 * plain colour is the colour of that mode. */
export type ColorPart = Color | { readonly light?: Color | null | undefined; readonly dark?: Color | null | undefined };

/** The house style of a video: what the engine draws (`picture`), what the narrator speaks
 * (`narration`), and the captions (`captions`) and the page (`page`) of the player. `m.theme` is
 * the complete default; a kit, a series and a video each give a part (`ThemePart`). The card reads
 * the complete theme of the video (`Heading.theme`). The page shows in the viewer's mode, so each
 * colour of `page` is a pair; the picture keeps its colours in both modes. */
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
  /** The mode of the page: `"viewer"` (the viewer's choice: the player's Appearance setting, which
   * follows the browser by default), or a mode that the video forces (`"light"` or `"dark"`): it
   * wins over the viewer's, and the player has no Appearance setting. The picture does not change
   * with the mode. */
  mode: "viewer" | Mode;
  /** The style rules of `aula check`: each key is the id of a rule (the code of its findings),
   * and the rule reads the facts of the video and reports its findings. `m.theme` has none: the
   * core holds no style rule. A base theme gives them, as `method` of `@beff/aula-method` does. A
   * part that gives `rules` adds its rules and settings to the parts before it: for one id, a
   * later rule replaces the rule and its settings, and a later setting changes its severity and
   * options. */
  rules: Readonly<Record<string, Rule>>;
  /** What the engine draws: the frame, the chrome (the title card, the chapter cards and the
   * docked heading) and the fonts of the texts. The same in the player and in the export. */
  picture: {
    /** The colour of the frame. */
    background: Color;
    /** The colour of a text and a shape that gives none (`m.Text`, `m.MathTex`, `m.Line`,
     * `m.Square`, `m.Arrow`, …): white by default. A colour given on the call wins. A light
     * `background` needs a dark ink. */
    ink: Color;
    /** The big heading of the card. */
    heading: Color;
    /** The kicker and the rule of the card, and the docked chapter number. */
    accent: Color;
    /** The docked heading. */
    docked: Color;
    /** The font size of the big heading. */
    headingSize: number;
    /** The font size of the kicker above it. */
    kickerSize: number;
    /** The font size of the docked heading. */
    dockedSize: number;
    /** The font size of the docked chapter number. */
    numberSize: number;
    /** The font family of the heading role: the big heading of the cards, the docked heading, and
     * each text with `role: "heading"`. A family of `fonts` or a built-in family: `"Nunito Sans"`
     * (the house font) or `"JetBrains Mono"`. */
    headingFont: string;
    /** The weight of the heading role (a Pango name or 1 to 1000): the weight of a heading text
     * that gives none. The family needs a face of it. */
    headingWeight: Weight;
    /** The font family of the body role: the family of every text that gives no `font` and no
     * other role (each `m.Text`, `m.MarkupText`, `m.Paragraph`, `m.DecimalNumber`, the text parts
     * of `m.Tex` and `m.MathTex`, the kicker and the docked chapter number). */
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
    /** The chapter card and the docked heading of each chapter and of the title card: the one
     * component that aula calls. */
    card: Card;
    /** The notice of the video: a short text that says who can see it, such as
     * `"Confidential — do not share"`, or `false` for no notice (the default). It shows on every
     * frame, the title card too, in the notice band 0.4 units high at the bottom edge of the
     * frame, in the `docked` colour at `numberSize`. Every video reserves the band, with or
     * without a notice: the content stays above it, `toEdge` and `toCorner` take its top as the
     * bottom edge, and `aula check` warns at content in it (`notice-overlap`). A non-commercial
     * voice puts its notice before this one when it speaks the video (`run-notice`); `false`
     * removes only the notice of the video. The pages of the video show the notice too. In the
     * part of a video, `false` removes the notice of its series. */
    notice: Notice;
  };
  /** What the narrator speaks. The same in the player and in the export. */
  narration: {
    /** The voice that this video recommends: one of `voices`. A run chooses the voice (`aula export
     * --voice`, the player's settings). */
    narrator: string;
    /** Seconds from the last sound of a paragraph to the first sound of the next paragraph of
     * the chapter: 0 or more. The pause is longer only when the narration waits for a move. */
    paragraphPauseSeconds: number;
    /** Seconds from the last sound of a sentence to the first sound of the next sentence of the
     * paragraph: 0 or more. */
    sentencePauseSeconds: number;
    /** The words that have one reading in all of the video:
     * `{ GB: { say: "Great Britain" }, Felix: { say: "Feelix", phonemes: { aula: "fˈilɪks" } } }`.
     * Each key is a written word, and each value is the reading (as for `pronounce`) that the
     * voices speak at each use of the word in a `say`, in the title and in a heading. A provider
     * says its phonemes, else the `say`, else the word as written. The match is the whole word,
     * with marks around it and a possessive `'s`, in the same case; a key that starts with a
     * lowercase letter also matches the word with a capital first letter. `pronounce` comes
     * first, and aula's own lexicon and misaki come after it. */
    lexicon: Lexicon;
  };
  /** The captions of the player: the default of each caption setting of a viewer. */
  captions: Captions;
  /** The music bed of the video (`AulaVideo({ music })`). */
  music: {
    /** The track of the bed: one of `TRACKS`. A video with music needs one: `m.theme` gives
     * none, and a video with music whose theme gives none is the error `track-missing`. The seed of the video picks the
     * takes of the track. The track is fixed when the video is built: the player has no setting
     * for it. */
    track?: Track | null | undefined;
  };
  /** The page of the player. */
  page: {
    /** The brand colour of the site, "#RRGGBB" in each mode: the selected tab, the chosen row, the
     * times of the transcript and the focus ring. It needs 4.5:1 on the page of its mode
     * (`accent-contrast`). */
    accent: ColorPair;
    /** Whether the video has an article: a page with all its text, beside the
     * player. `aula site` writes it, and the view switch of the player links to it. */
    article: boolean;
    /** Whether the video has slides: a page with one slide for the title, one
     * for each chapter and one for each paragraph, beside the player. `aula site` writes it,
     * and the view switch links to it. With it off, `aula check` gives no `slide-empty`. */
    slides: boolean;
  };
}

/** The groups of a theme. */
/** The groups of fields of a theme. */
export type ThemeGroup = Exclude<keyof Theme, "mode" | "rules">;

/** A part of a theme: each group and each field is optional, and each colour is a `ColorPart`. A
 * kit exports one, and a series and a video give one (`AulaSeries({ theme })`,
 * `AulaVideo({ theme })`). */
export type ThemePart = {
  readonly mode?: Theme["mode"] | null | undefined;
  readonly rules?:
    | {
        readonly [Id in keyof RuleOptions]?: Rule | RuleSetting<RuleOptions[Id]> | null | undefined;
      }
    | null
    | undefined;
} & {
  readonly [G in ThemeGroup]?: {
    readonly [F in keyof Theme[G]]?: Theme[G][F] extends ColorPair ? ColorPart : NonNullable<Theme[G][F]>;
  };
};

/** The default theme: the mode of the viewer, light text on a dark frame with an amber accent,
 * the house font, the default card, the default voice of the catalog, and the captions on, white on dark.
 * It gives no music track: each repository gives its own (`theme.music.track`). */
export const theme: Theme = {
  mode: "viewer",
  rules: {},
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
    fonts: [],
    card,
    notice: false,
  },
  narration: {
    get narrator() {
      return runDefaultVoice() ?? "";
    },
    paragraphPauseSeconds: 2.0,
    sentencePauseSeconds: 1.0,
    lexicon: {},
  },
  captions: { on: true, size: "medium", colors: "white-on-dark" },
  music: {},
  page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
};

/** The check of one field of a part: it throws when `value` (from JavaScript with no types) is
 * not a value of the field. `at` names the field (`AulaVideo: theme.picture.fonts`). */
type FieldCheck = (at: string, value: unknown, call: Error) => void;

/** True for an object that is not an array. */
const isObject = (v: unknown): v is object => typeof v === "object" && v != null && !Array.isArray(v);

const color: FieldCheck = (at, value) => {
  if (typeof value !== "string") fault(`${at} must be a colour string`, 'a colour such as "#0F1318"');
};

/** The background of the page in each mode: `--aula-page-bg` of `PAGE_TOKENS`. */
const PAGE_BACKGROUND: ColorPair = {
  light: PAGE_TOKENS.light["--aula-page-bg"],
  dark: PAGE_TOKENS.dark["--aula-page-bg"],
};

/** The share of the accent in the soft accent of the page (the chosen row): `--aula-accent-soft` of
 * `app.css` mixes the accent with the page background in sRGB. */
const SOFT_SHARE = 0.12;

/** The contrast that the accent needs on the page: it is the colour of text (WCAG 2.2 AA). */
const ACCENT_CONTRAST = 4.5;

/** The least contrast of the accent `accent` on the page of the mode `mode`: on the page background
 * and on the soft accent (the chosen row), where the accent is the colour of text. */
function accentContrast(accent: Color, mode: Mode): number {
  const page = PAGE_BACKGROUND[mode];
  const soft = engine().colorMix(page, accent, SOFT_SHARE);
  return Math.min(engine().colorContrast(accent, page), engine().colorContrast(accent, soft));
}

const hexColor: FieldCheck = (at, value) => {
  if (typeof value !== "string" || !/^#[0-9A-Fa-f]{6}$/.test(value)) {
    fault(`${at} must be a colour "#RRGGBB"; it is ${JSON.stringify(value)}`, 'a colour such as "#1E2630"');
  }
};

/** Throws at the call `call` of `name` when the accent of the page of `complete` has a contrast
 * under 4.5:1 on the page of a mode (`accent-contrast`). The contrast needs the engine, so
 * `resolveVideos` checks it, and not the constructors at the import of a module. */
export function checkAccent(name: string, complete: Theme, call: Error): void {
  for (const mode of ["light", "dark"] as const) {
    const value = complete.page.accent[mode];
    const found = accentContrast(value, mode);
    if (found >= ACCENT_CONTRAST) continue;
    throw new AulaError(
      {
        severity: "error",
        code: "accent-contrast",
        message: `${name}: theme.page.accent.${mode}: ${value} is ${found.toFixed(2)}:1 on the ${mode} page; the text of the page needs ${String(ACCENT_CONTRAST)}:1`,
        hint: mode === "light" ? "give a darker colour for the light page" : "give a lighter colour for the dark page",
        stack: [],
        related: [],
      },
      call,
    );
  }
}

/** The check of a colour of the page in a part: a pair of one or both modes, or a plain colour in
 * a part that forces a mode. `mode` is the mode of the part. `checkAccent` checks the contrast. */
const pageColor =
  (mode: unknown): FieldCheck =>
  (at, value, call) => {
    const pair = '{ light: "#0B57D0", dark: "#8AB4F8" }';
    if (typeof value === "string") {
      if (mode === "light" || mode === "dark") {
        hexColor(at, value, call);
        return;
      }
      fault(
        `${at}: a plain colour needs a forced mode; give the colour of each mode`,
        `${pair}, or mode: "light" or "dark" in the same part`,
      );
    }
    if (!isObject(value)) fault(`${at} must be a colour string or a pair of colours`, pair);
    for (const [key, one] of Object.entries(value)) {
      if (key !== "light" && key !== "dark") fault(`${at}: a colour has no mode ${key}`, pair);
      hexColor(`${at}.${key}`, one, call);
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

const fonts: FieldCheck = (at, value, call) => {
  const usage = 'import bold from "./fonts/Poppins-Bold.ttf"; fonts: [{ family: "Poppins", weight: 700, file: bold }]';
  if (!Array.isArray(value)) fault(`${at} must be a list`, usage);
  for (const [i, font] of (value as readonly unknown[]).entries()) {
    const here = `${at}[${String(i)}]`;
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
  const usage = 'notice: "Confidential — do not share", notice: { text: "…" }, or notice: false for no notice';
  const text = isObject(value) && Object.keys(value).length === 1 ? Reflect.get(value, "text") : value;
  if (typeof text !== "string") fault(`${at} must be a string, { text: string } or false`, usage);
  if (text.trim() === "" || /[\r\n]/.test(text)) fault(`${at}: the text must be one line that is not empty`, usage);
};

/** A narrator is a voice id: a theme is checked where it is written, with no run. The
 * recommendation is data of the video; `aula check` checks it against the catalog and the
 * language of the video (`checkNarrator`). */
const narrator: FieldCheck = (at, value) => {
  if (typeof value !== "string") fault(`${at} must be a voice id`, 'narration: { narrator: "phonon/maeve" }');
};

/** The tracks, for a hint: `"minor-94", "major-107", "major-125"`. */
const trackList = TRACKS.map((t) => JSON.stringify(t)).join(", ");

/** The music track of `complete`, the theme of a video with music: it throws `track-missing` at
 * `call` when the theme gives none. aula has no default track, so the music of a video never
 * changes with a new default. */
export function trackOf(complete: Theme, call: Error): Track {
  const { track: given } = complete.music;
  if (given != null) return given;
  throw new AulaError(
    {
      severity: "error",
      code: "track-missing",
      message: "AulaVideo: the video has music, and its theme gives no music track (theme.music.track)",
      hint: `give music: { track } in the theme of the repository, a series or the video, one of the tracks: ${trackList}`,
      stack: [],
      related: [],
    },
    call,
  );
}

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

const pause: FieldCheck = (at, value, call) => {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return;
  throw new AulaError(
    {
      severity: "error",
      code: "pause-invalid",
      message: `${at} must be a number of seconds, 0 or more; it is ${typeof value === "number" ? String(value) : JSON.stringify(value)}`,
      hint: "give a number such as 1.5, or leave it out for the value of the series or the default",
      stack: [],
      related: [],
    },
    call,
  );
};

const lexicon: FieldCheck = (at, value) => {
  if (!isObject(value)) fault(`${at} must be an object of words`, 'lexicon: { GB: { say: "Great Britain" } }');
};

/** The check of a field whose value is one of `options`. */
const oneOf =
  (options: readonly unknown[]): FieldCheck =>
  (at, value) => {
    if (!options.includes(value)) {
      fault(`${at} must be ${options.map((o) => JSON.stringify(o)).join(" or ")}; it is ${JSON.stringify(value)}`);
    }
  };

/** The check of each field of each group, in a part of the mode `mode`: the groups and the fields
 * of a theme are the keys of this table. */
const checks = (mode: unknown): { readonly [G in ThemeGroup]: { readonly [F in keyof Theme[G]]-?: FieldCheck } } => ({
  picture: {
    background: hexColor,
    ink: hexColor,
    heading: color,
    accent: color,
    docked: color,
    headingSize: fontSize,
    kickerSize: fontSize,
    dockedSize: fontSize,
    numberSize: fontSize,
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
  narration: { narrator, paragraphPauseSeconds: pause, sentencePauseSeconds: pause, lexicon },
  captions: {
    on: oneOf([true, false]),
    size: oneOf(["small", "medium", "large"]),
    colors: oneOf(["white-on-dark", "yellow-on-dark"]),
  },
  music: { track },
  page: { accent: pageColor(mode), article: oneOf([true, false]), slides: oneOf([true, false]) },
});

/** The modes of a theme. */
const MODES = ["viewer", "light", "dark"] as const;

/** True for one of the three severities of a rule. */
const isSeverity = (v: unknown): v is RuleSeverity => v === "off" || v === "warn" || v === "error";

/** True for a rule: an object of its `options` and its `create` function. */
const isRule = (v: unknown): v is Rule =>
  isObject(v) && isObject(Reflect.get(v, "options")) && typeof Reflect.get(v, "create") === "function";

/** True for an object, as a record of keys to values. */
const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v != null && !Array.isArray(v);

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
  let given: Readonly<Record<string, unknown>> | undefined | null;
  if (options != null) {
    if (!isRecord(options)) fault(`${at}: ${rule}: its options must be an object`);
    given = options;
  }
  return {
    severity,
    ...(given == null ? {} : { options: given }),
  };
}

/** The options of `rule` given in a setting, checked against the options that the rule declares
 * (its default values): each key exists, and each value has the type of its default. */
function checkOptions(
  at: string,
  id: string,
  rule: Rule,
  given: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const where = `${at}: the rule ${JSON.stringify(id)}`;
  const allowed = Object.keys(rule.options);
  for (const [key, value] of Object.entries(given)) {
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
  return given;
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

/** The check of `rules`: a record from a rule id to a rule, one of the three severities, or
 * `[severity, options]`. */
const rules: FieldCheck = (at, value) => {
  const usage =
    'rules: { "my-rule": { options: {}, create: (options) => ({ play(stage, report) {} }) }, "other-rule": "off" }';
  if (!isObject(value)) fault(`${at} must be an object of rules by id`, usage);
  for (const [id, entry] of Object.entries(value)) {
    if (isRule(entry)) {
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

/** Throws at the call `call` of `name` when `part` (from JavaScript with no types) is not a part
 * of a theme: a group or a field that a theme does not have, or a value that is not a value of
 * its field (`undefined` too: a part leaves out a field that it does not give). `field` names
 * the part in the messages (`"theme"` for a `theme`, `"base"` for a `base`). */
export function checkThemePart(name: string, part: unknown, call: Error, field: string): void {
  if (part == null) return;
  const usage = `${field}: { picture: { background: "#0F1318" }, narration: { narrator: "aula/aula" } }`;
  if (!isObject(part)) fault(`${name}: the ${field} must be an object of groups`, usage);
  const mode: unknown = Reflect.get(part, "mode");
  const table: Readonly<Record<string, Readonly<Record<string, FieldCheck>>>> = checks(mode);
  for (const [group, fields] of Object.entries(part)) {
    if (group === "mode") {
      oneOf(MODES)(`${name}: ${field}.mode`, fields, call);
      continue;
    }
    if (group === "rules") {
      rules(`${name}: ${field}.rules`, fields, call);
      continue;
    }
    const fieldChecks = Object.hasOwn(table, group) ? table[group] : undefined;
    if (fieldChecks == null) {
      fault(
        `${name}: a theme has no group ${group}`,
        `give only mode, rules and the groups ${Object.keys(table).join(", ")}`,
      );
    }
    if (!isObject(fields)) fault(`${name}: ${field}.${group} must be an object of fields`, usage);
    for (const [fieldName, value] of Object.entries(fields)) {
      const check = Object.hasOwn(fieldChecks, fieldName) ? fieldChecks[fieldName] : undefined;
      if (check == null) {
        fault(
          `${name}: ${field}.${group} has no field ${fieldName}`,
          `give only the fields ${Object.keys(fieldChecks).join(", ")}`,
        );
      }
      check(`${name}: ${field}.${group}.${fieldName}`, value, call);
    }
  }
}

/** The problems of `part` (from JavaScript with no types) as a part of a theme, as diagnostics:
 * empty when `part` is a valid part (or absent). `name` and `field` name the part in the
 * messages, as `checkThemePart`. */
export function themePartProblems(name: string, part: unknown, field: string): Diagnostic[] {
  const checked = runUserCode(() => {
    checkThemePart(name, part, new Error(`${name}: ${field}`), field);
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

/** The page colour `value` of a part that forces the mode `mode`, as the modes that it gives: a
 * plain colour is the colour of the forced mode (the check allows it only with one). */
const modesOf = (value: ColorPart, mode: Theme["mode"] | undefined | null): Partial<ColorPair> => {
  if (typeof value === "string") return { [mode === "light" ? "light" : "dark"]: value };
  const pair: Partial<ColorPair> = {};
  if (value.light != null) pair.light = value.light;
  if (value.dark != null) pair.dark = value.dark;
  return pair;
};

/** The parts laid over each other, in order: for each field, the last part that gives it wins.
 * Each mode of a page colour is a field of its own: `{ dark: "#8AB4F8" }` keeps the light colour
 * of the parts before it, and in a part that forces a mode a plain colour is the colour of that
 * mode. The font files (`picture.fonts`), the words (`narration.lexicon`) and the rules
 * (`rules`) add up: for one family, weight and style the last file wins, for one word the last
 * reading, and for one rule id the parts are applied in order. A later rule replaces the rule and
 * its settings. A later setting changes the severity and lays its options over the options before
 * them and the defaults of the rule. The rules stay in the order in which their ids first appear.
 * With `m.theme` first, the result is a complete theme. A video with a kit and no series:
 * `theme: m.mergeTheme(kit.theme, { narration: { narrator: "phonon/maeve" } })`. */
export function mergeTheme(base: Theme, ...parts: readonly ThemePart[]): Theme;
export function mergeTheme(...parts: readonly ThemePart[]): ThemePart;
export function mergeTheme(...parts: readonly (Theme | ThemePart)[]): Theme | ThemePart {
  const call = new Error("m.mergeTheme");
  const merged: Record<string, Record<string, unknown>> = {};
  let mode: Theme["mode"] | undefined | null;
  const byId = new Map<string, Rule | RuleSettingValue>();
  let given = false;
  let files: readonly FontFile[] | undefined | null;
  let words: Lexicon | undefined | null;
  let accent: Partial<ColorPair> | undefined | null;
  for (const part of parts) {
    checkThemePart("m.mergeTheme", part, call, "theme");
    const { mode: forced, rules: partRules, ...groups } = part;
    if (forced != null) mode = forced;
    if (partRules != null) {
      given = true;
      for (const [id, entry] of Object.entries(partRules)) {
        if (isRule(entry)) {
          byId.set(id, entry);
          continue;
        }
        const setting = settingOf("m.mergeTheme: theme.rules", id, entry);
        const prior = byId.get(id);
        if (prior != null && isRule(prior)) byId.set(id, foldSetting("m.mergeTheme: theme.rules", id, prior, setting));
        else if (prior != null) byId.set(id, mergeSettings(prior, setting));
        else byId.set(id, setting);
      }
    }
    for (const [group, fields] of Object.entries(groups)) {
      Object.assign((merged[group] ??= {}), fields);
    }
    if (part.page?.accent != null) accent = { ...accent, ...modesOf(part.page.accent, forced) };
    if (part.picture?.fonts != null) files = addFonts(files, part.picture.fonts);
    if (part.narration?.lexicon != null) words = { ...words, ...part.narration.lexicon };
  }
  if (files != null) Object.assign((merged["picture"] ??= {}), { fonts: files });
  if (words != null) Object.assign((merged["narration"] ??= {}), { lexicon: words });
  if (accent != null) Object.assign((merged["page"] ??= {}), { accent });
  const mergedRules = Object.fromEntries(
    [...byId].map(([id, value]) => [
      id,
      isRule(value) ? value : value.options == null ? value.severity : [value.severity, value.options],
    ]),
  );
  const withRules = given ? { rules: mergedRules, ...merged } : merged;
  return mode == null ? withRules : { mode, ...withRules };
}
