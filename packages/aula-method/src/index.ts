/** The checks of the aula method: each paragraph names its sources (each path a file) and the
 * one mechanism that the viewer must understand, and the texts on screen name things and are
 * few. RULES.md
 * tags these rules [check]. The core never imports this package: `paragraph` returns a core paragraph row whose
 * check returns each broken rule as a finding with a message that says the fix, which
 * `aula check` prints. */
import {
  paragraph as row,
  tagText,
  type Check,
  type CheckedChapter,
  type CheckedParagraph,
  type Finding,
  type Instant,
  type Row,
  type Shown,
} from "@beff/aula";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it, or `["recap"]` for a paragraph that only repeats earlier
   * ones. A source with no space and no `://`, and with a `/` or a `.`, is a path from the
   * working directory, and it must be a file. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
}

/** The most labels on screen at one instant, approximately (Pictures 11). */
const MAX_LABELS = 8;
/** The opacity over which a text counts as a label on screen: a text that fades in or out
 * counts while it is more than half opaque. */
const LABEL_OPACITY = 0.5;
/** The most words of one text on screen. */
const MAX_TEXT_WORDS = 3;
/** Consecutive narration words that make a text on screen an echo. */
const ECHO_WORDS = 3;
/** Whole words that say a dashed shape is a view rather than a measurement. `plan` and `planned`
 * are each a word: a longer word such as `planet` is not a plan (issue #524). */
const ATTRIBUTION_WORDS = new Set([
  "view",
  "claim",
  "forecast",
  "estimate",
  "proposed",
  "plan",
  "planned",
  "external",
  "schematic",
  "expected",
  "alleged",
]);
/** A kind of view that is more than one word. The words must be the whole phrase. */
const ATTRIBUTION_PHRASES: readonly (readonly string[])[] = [["not", "measured"]];
/** A capital letter that starts a label, not a name. "The team's" names no owner. */
const DETERMINERS = new Set(["a", "an", "the"]);
/** The largest gap, in frame units, between a dashed shape and its attribution text. */
const NEAR = 1;
const quote = (s: string): string => JSON.stringify(s);

/** The lowercase words of `text`: runs of `[a-z0-9$%]`. */
function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9$%]+/g) ?? [];
}

/** True for a source that is a path: it has no space and no `://`, and it has a `/` or a `.`.
 * So `recap`, URLs and free text are not paths. */
function isPath(source: string): boolean {
  return !/\s/.test(source) && !source.includes("://") && /[/.]/.test(source);
}

/** True if `text` repeats three or more consecutive words of the narration. */
function echoes(text: string, narration: string): boolean {
  const tokens = words(text);
  const spoken = ` ${words(narration).join(" ")} `;
  for (let i = 0; i + ECHO_WORDS <= tokens.length; i++) {
    if (spoken.includes(` ${tokens.slice(i, i + ECHO_WORDS).join(" ")} `)) return true;
  }
  return false;
}

/** One word of a label. `text` is lower case and has no trailing `'s`. */
interface LabelWord {
  text: string;
  /** True when the word as written starts with a capital letter. */
  capital: boolean;
  /** True when the word as written ends in `'s` or `’s`. */
  possessive: boolean;
}

/** The words of a label. A trailing `'s` or `’s` stays on its word, as a possessive. */
function labelWords(text: string): LabelWord[] {
  const out: LabelWord[] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}$%&.-]+(?:['’]s)?/gu)) {
    const raw = match[0];
    const possessive = /['’]s$/u.test(raw);
    const stem = possessive ? raw.slice(0, -2) : raw;
    out.push({ text: stem.toLowerCase(), capital: /^\p{Lu}/u.test(stem), possessive });
  }
  return out;
}

/** True when the words are a kind of view, as a whole word or a whole phrase. */
function hasKindWord(tokens: LabelWord[]): boolean {
  const texts = tokens.map((token) => token.text);
  if (texts.some((token) => ATTRIBUTION_WORDS.has(token))) return true;
  return ATTRIBUTION_PHRASES.some((phrase) =>
    texts.some((_, start) => phrase.every((part, index) => texts[start + index] === part)),
  );
}

/** True when a possessive names an owner. The owner is a capitalised word of the phrase that
 * is not a determiner, so "Smith's", "PBS team's" and "IMF staff's" count, and "the team's"
 * does not. The name can be a word before the possessive. */
function hasNamedOwner(tokens: LabelWord[]): boolean {
  return tokens.some(
    (token, index) =>
      token.possessive && tokens.slice(0, index + 1).some((word) => word.capital && !DETERMINERS.has(word.text)),
  );
}

/** True if `text` says whose view a dashed shape is ("Smith's view", "PBS team's plan", "IMF forecast"). */
function isAttribution(text: string): boolean {
  const tokens = labelWords(text);
  return hasKindWord(tokens) || hasNamedOwner(tokens);
}

/** True if the bounds of `a` and `b` are at most `NEAR` apart. */
function near(a: Shown, b: Shown): boolean {
  const dx = Math.max(a.low[0] - b.high[0], b.low[0] - a.high[0], 0);
  const dy = Math.max(a.low[1] - b.high[1], b.low[1] - a.high[1], 0);
  return Math.hypot(dx, dy) <= NEAR;
}

/** The broken rules of paragraph `p` of the complete chapter text `chapter`. A kit that adds
 * its own rules calls it and adds its findings (refer to `paragraph`). */
export function findings(p: CheckedParagraph, chapter: CheckedChapter, notes: ParagraphNotes): Finding[] {
  const out: Finding[] = [];
  const add = (message: string, at = p.place): void => {
    out.push({ message, ...(at === undefined ? {} : { at }) });
  };
  if (notes.mechanism.trim() === "")
    add("the paragraph has no mechanism: name the one mechanism that the viewer must understand");
  if (notes.sources.length === 0) add('the paragraph has no sources (give its sources, or ["recap"])');
  for (const source of notes.sources) {
    if (isPath(source) && !chapter.exists(source))
      add(`${quote(source)}: this path is not a file: correct the path or add the file`);
  }
  const spoken = chapter.paragraphs.flatMap((q) => q.says.map((say) => say.text)).join(" ");
  const texts = new Map<string, Shown>();
  for (const instant of p.screen.instants) {
    for (const shown of instant.texts) texts.set(JSON.stringify([shown.place, shown.text]), shown);
  }
  for (const shown of texts.values()) {
    if (shown.text.split(/\s+/).filter(Boolean).length > MAX_TEXT_WORDS)
      add(`text on screen over ${String(MAX_TEXT_WORDS)} words: ${quote(shown.text)}; make it shorter`, shown.place);
    if (echoes(shown.text, spoken))
      add(`text on screen repeats the narration: ${quote(shown.text)}; use other words`, shown.place);
  }
  // At most about eight labels on screen at each instant: report the most of each move.
  const labels = new Map<string, { count: number; at: Instant["place"] }>();
  for (const instant of p.screen.instants) {
    const count = new Set(instant.texts.filter((t) => t.opacity > LABEL_OPACITY).map((t) => t.id)).size;
    const key = JSON.stringify(instant.place);
    if (count > (labels.get(key)?.count ?? MAX_LABELS)) labels.set(key, { count, at: instant.place });
  }
  for (const { count, at } of labels.values())
    add(
      `${String(count)} labels on screen (about ${String(MAX_LABELS)} at most): show fewer labels at one time, or split the picture`,
      at,
    );
  // A dashed shape needs an attribution text near it at one instant at least.
  const unattributed = new Map<number, Shown>();
  const attributed = new Set<number>();
  for (const instant of p.screen.instants) {
    for (const dashed of instant.dashed) {
      if (instant.texts.some((shown) => isAttribution(shown.text) && near(shown, dashed))) attributed.add(dashed.id);
      else unattributed.set(dashed.id, dashed);
    }
  }
  for (const [id, dashed] of unattributed) {
    if (!attributed.has(id))
      add(
        'dashed shape with no attribution text near it: put a text that says whose view it is, such as "Smith\'s view", next to it',
        dashed.place,
      );
  }
  const last = chapter.number === chapter.count && p.index === chapter.paragraphs.length - 1;
  if (last && !(notes.sources.length === 1 && notes.sources[0] === "recap"))
    add('the video must end with a recap paragraph (sources: ["recap"])');
  return out;
}

/** ``paragraph`mechanism`({ sources })``: a paragraph with its notes, a core paragraph
 * row. The text of the tag is the mechanism: one line, with no `${…}`. `aula timeline` prints the
 * notes. Each finding is a warning at the paragraph's line. The default check is `findings`. A
 * kit gives its own check to add or remove findings:
 * ``paragraph`…`(notes, (p, chapter) => [...findings(p, chapter, { mechanism, ...notes }), ...mine(p)])``. */
export function paragraph(
  strings: TemplateStringsArray,
): (notes: Omit<ParagraphNotes, "mechanism">, check?: Check) => Row {
  const mechanism = tagText("paragraph", strings);
  return ({ sources }, check) =>
    row({ mechanism, sources }, check ?? ((p, chapter) => findings(p, chapter, { mechanism, sources })));
}
