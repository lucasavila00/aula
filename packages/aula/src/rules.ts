// The style rules of `aula check` (#1392): the API that a rule is written in, and the runner
// that calls its hooks. The core holds no style rule. It gives read-only facts about the video
// (the text of each chapter, the stage after each animation, the narrator's clock) and calls the
// hooks of the rules of the theme (`theme.rules`); each rule reports its findings. The rules of
// aula are in `@beff/aula-method`, and a kit or a project writes its own in the same way.
//
// The engine measures the stage in Rust (the boxes, the font sizes, the missing glyphs, the
// contrast, the safe area), one time for each play and only when a rule reads it, and it answers
// the spatial queries (`near`, `textPairs`) on a grid of the boxes: a rule asks what is near a
// box, and never compares every pair of texts.

import { currentEngine, engine } from "./run-engine.ts";
import type {
  ArrowFact,
  CameraFact,
  Rect,
  Chapter as RawChapter,
  Pace,
  PictureFact,
  RegionFact,
  RepositoryFacts,
  SceneWeight,
  StageFacts,
  TextFact,
  TimedMove,
  TimedParagraph,
  ChapterText as RawChapterText,
  Diagnostic,
  Location,
  NarrationLanguage,
  ParagraphText as RawParagraphText,
} from "aula-engine";
import { Lazy, runUserCode } from "aula-engine";

/** The notes of a paragraph: plain data that a kit gives and `aula timeline` prints, in order. */
export type Notes = Readonly<Record<string, string | readonly string[]>>;

/** What each fact of the stage has: the object (`id`, the same in every play of the chapter), its
 * Manim class (`kind`), the line of the call that first showed it (`place`), its box in the
 * scene (`box`), its box on the screen as the camera shows it (`screenBox`), and whether it is in
 * screen space (`s.addFixedInFrameMobjects`, and the notice). The two boxes are equal in screen space,
 * and while the camera shows the full picture. */
export type ObjectFact = Pick<TextFact, "id" | "kind" | "place" | "box" | "screenBox" | "fixedInFrame">;

/** The stage at the end of one animation of the order pass: after each `s.play` and each
 * `s.fadeAll`, the card's too. The engine measures it when a rule first reads it in the hook: read
 * it in the hook, not later. */
export interface Stage {
  /** The chapter line of the call that the hook follows. */
  readonly place: Location;
  /** The number of moves (each `show` and `open`) so far: 0 before the first. A text that leaves
   * at the same number that showed it was never on screen at the end of a move. */
  readonly move: number;
  /** The frame, in scene units (14.2 by 8, y up). */
  readonly frame: Rect;
  /** Where the camera is: `frame` is the part of the scene that the screen shows (`s.camera.frame`).
   * It is equal to `frame` of the stage while the camera shows the full picture. */
  readonly camera: CameraFact;
  /** The margin of the ambient motion on each side of the frame: the safe area is the frame less it,
   * so no ambient motion moves a point of it out of the frame. */
  readonly margin: readonly [number, number];
  readonly safeArea: Rect;
  /** The notice band at the bottom of the frame, always reserved with or without a notice. */
  readonly noticeBand: Rect;
  /** The bottom quarter of the frame, where the captions and the controls of a player show. */
  readonly captionBand: Rect;
  /** Every text, also in screen space, in the order of the stage. A text narrower than 0.05 units is
   * empty, and is not here. */
  readonly texts: readonly TextFact[];
  /** Every painted region that is not a part of a text: a closed outline, a fill or a picture. */
  readonly regions: readonly RegionFact[];
  readonly arrows: readonly ArrowFact[];
  readonly pictures: readonly PictureFact[];
  /** The first two animations (counted from 1) of the play whose objects share a member; undefined
   * when none do, and after a `fadeAll`. */
  readonly shared: readonly [number, number] | undefined | null;
  /** The texts and the regions whose box is nearer than `gap` to `box`, in the order of `texts`,
   * then of `regions`. The engine answers on a grid of the boxes. */
  near(box: Rect, gap: number): readonly (TextFact | RegionFact)[];
  /** Each pair of texts with two lines nearer than `gap`, one time, in the order of `texts`. */
  textPairs(gap: number): readonly (readonly [TextFact, TextFact])[];
}

/** The text of a chapter, as the text pass wrote it (the heading, the metaphor, and each paragraph
 * with its notes, its says, its moves and its embeds, each with its place), with the chapter's
 * number (from 1) and the number of chapters of the video. */
export interface ChapterFacts extends RawChapterText {
  number: number;
  count: number;
  /** True when `path`, from the repository (the folder of `aula.json` in the CLI), is a file
   * (`Host.exists`). */
  exists(path: string): boolean;
}

/** One paragraph of the text, with its index in the chapter (from 0) and its notes. */
export interface ParagraphFacts extends Omit<RawParagraphText, "notes"> {
  index: number;
  notes: Notes;
}

/** True when the say `say` of a paragraph ends a sentence: its last word ends with `.`, `!`, `?`
 * or `…`, with closing marks after it allowed (`It ends."`). The narration's own rule: the narration
 * stops after a say that ends a sentence. */
export function endsSentence(say: RawParagraphText["says"][number]): boolean {
  return engine().endsSentence(say.text);
}

/** True when `path` matches the glob pattern `pattern`, for a rule of the files of the repository:
 * `*` is any text in one name, `**` is any folders, `?` is one character, `[a-z]` is one character
 * of a set, and `{a,b}` is one of its parts. */
export function matchesGlob(pattern: string, path: string): boolean {
  return engine().matchesGlob(pattern, path);
}

/** A chapter on the narrator's clock: its pace (undefined when the narrator did not count its
 * words: an estimate) and each paragraph's clock. */
export interface TimedChapter extends ChapterFacts {
  pace: Pace | undefined | null;
  /** For each paragraph: the words that the narrator spoke (undefined in an estimate), the seconds
   * of its speech, whether the narrator gave the time of each word, and the second at which each
   * say starts from the start of its cue, and last the end of the speech. */
  timed: readonly TimedParagraph[];
  /** The size of the scene after gzip, and what each line of the chapter puts in it, the largest
   * first (undefined when no frame is drawn). */
  scene: SceneWeight | undefined | null;
}

/** A video of a checked folder: its id, the line of its `AulaVideo`, and its music (undefined with
 * `music: false`): the seed, and the bed that the seed picks. */
export interface VideoFacts {
  id: string;
  place: Location;
  music: { seed: string; bed: string } | undefined | null;
}

/** A finding of a rule. The code is the id of the rule, and the severity is the rule's. `at`: the
 * default is the line of the hook (the play, the move, the paragraph or the chapter). */
export type Report = (finding: {
  message: string;
  at?: Location | undefined | null;
  hint?: string | undefined | null;
  related?: readonly (readonly [label: string, at: Location])[] | undefined | null;
}) => void;

/** The hooks of a rule. Each is optional: a rule gives only the hooks that it needs. */
export interface Hooks {
  /** The order pass (`aula check`), no clock: after each animation, with the stage at its end. */
  play?: ((stage: Stage, report: Report) => void) | null | undefined;
  /** The order pass: after the last move of each paragraph. */
  paragraph?: ((paragraph: ParagraphFacts, chapter: ChapterFacts, report: Report) => void) | null | undefined;
  /** The order pass: after the last paragraph of the chapter. */
  chapter?: ((chapter: ChapterFacts, report: Report) => void) | null | undefined;
  /** The narrator's clock (`aula check`, `timeline`, `preview`, `export`): one call for each move,
   * with its seconds. */
  timedMove?: ((move: TimedMove, report: Report) => void) | null | undefined;
  /** The narrator's clock: one call for each chapter (not the title card). */
  timedChapter?: ((chapter: TimedChapter, report: Report) => void) | null | undefined;
  /** `aula check`: one call with the videos of the repository. */
  playlist?: ((videos: readonly VideoFacts[], report: Report) => void) | null | undefined;
  /** `aula check` of whole videos (no chapter numbers): one call with the files of the repository, its
   * modules and their imports. Give a finding the `place` of its file, module or import. */
  repository?: ((repository: RepositoryFacts, report: Report) => void) | null | undefined;
}

/** The severity of a rule or of its setting: `"off"` removes the rule, `"warn"` reports its
 * findings as warnings, and `"error"` as errors (`aula check` fails). */
export type RuleSeverity = "off" | "warn" | "error";

/** The options of a rule that has none: no key is accepted. */
export type NoOptions = { readonly [option: string]: never };

/** The options of the rule `R`, as its definition declares them. */
export type OptionsOf<R> = R extends Rule<infer Options> ? Options : never;

/** The setting of one rule in a theme part: a severity, or `[severity, options]` (an option left
 * out keeps its default). */
export type RuleSetting<Options> =
  | RuleSeverity
  | readonly [severity: RuleSeverity, options?: Partial<Options> | null | undefined];

/** The options of each rule id that the packages of a program ship: a package adds its ids by
 * declaration merging, derived from its `rules` record. */
// oxlint-disable-next-line typescript/no-empty-interface -- a package adds its rule ids by declaration merging
export interface RuleOptions {}

/** The ids and options of a rules record, for a package to add to `RuleOptions` by declaration
 * merging. */
export type RuleOptionsOf<Rules> = {
  readonly [Id in keyof Rules]: OptionsOf<Rules[Id]>;
};

/** One style rule. Its key in `theme.rules` is its code in the findings (`warning[layout-tiny]: …`).
 * `options` are its numbers, with their defaults; `languages` gives the defaults of a narration
 * language, which replace `options` for that language; `create` gets them. */
export interface Rule<Options extends object = object> {
  /** One sentence on what the rule finds, for the table of rules of the package. */
  readonly summary: string;
  /** The severity of its findings: `"warn"` (the default), `"error"` (`aula check` fails), or
   * `"off"` (the run skips the rule). */
  readonly severity?: RuleSeverity | null | undefined;
  readonly options: Options;
  /** The option defaults for a narration language: the language of the repository's `aula.json` picks
   * one. An option given in the theme wins for every language. */
  readonly languages?: Partial<Record<NarrationLanguage, Partial<Options>>> | null | undefined;
  /** aula calls it one time for each pass of a chapter (the order pass, the clock) and one time for
   * the playlist hook and for the repository hook. A rule that remembers something between two hooks keeps it in the closure. */
  create(options: Options): Hooks;
}

/** The findings of the rules of one pass, each one time: a finding with the code, the message and
 * the place of one before it is dropped. */
class Findings {
  readonly list: Diagnostic[] = [];
  readonly #seen = new Set<string>();

  add(id: string, rule: Rule, finding: Parameters<Report>[0], fallback: Location | undefined | null): void {
    const location = finding.at ?? fallback;
    const key = JSON.stringify([id, finding.message, location]);
    if (this.#seen.has(key)) return;
    this.#seen.add(key);
    this.list.push({
      severity: rule.severity === "error" ? "error" : "warning",
      code: id,
      message: finding.message,
      ...(location == null ? {} : { location }),
      ...(finding.hint == null ? {} : { hint: finding.hint }),
      stack: [],
      related: (finding.related ?? []).map(([label, at]) => ({ label, location: at })),
    });
  }

  /** The error of a hook that threw, at `place`. */
  threw(id: string, hook: string, thrown: unknown, place: Location | undefined | null): void {
    const why = thrown instanceof Error ? thrown.message : String(thrown);
    const location = place;
    this.list.push({
      severity: "error",
      code: "rule-threw",
      message: `the rule ${id} threw in its ${hook} hook: ${why}`,
      ...(location == null ? {} : { location }),
      hint: "a rule reports its findings and never throws: fix the rule of the kit",
      stack: [],
      related: [],
    });
  }
}

/** The created rules of one pass, and their findings. */
class Run {
  readonly findings = new Findings();
  readonly #rules: { id: string; rule: Rule; hooks: Hooks }[] = [];

  constructor(rules: Readonly<Record<string, Rule>>, place: Location | undefined | null, language: NarrationLanguage) {
    for (const [id, rule] of Object.entries(rules)) {
      if (rule.severity === "off") continue;
      const options: object = { ...rule.options, ...rule.languages?.[language] };
      const made = runUserCode(() => rule.create(options));
      if (made._tag === "Left") this.findings.threw(id, "create", made.left, place);
      else this.#rules.push({ id, rule, hooks: made.right });
    }
  }

  /** True when a rule has the hook `name`. */
  has(name: keyof Hooks): boolean {
    return this.#rules.some(({ hooks }) => hooks[name] != null);
  }

  /** Calls the hook `name` of each rule with `call`, in the order of the rules; `place` is the
   * default place of a finding and the place of a hook that throws. */
  call(name: keyof Hooks, place: Location | undefined | null, call: (hooks: Hooks, report: Report) => void): void {
    for (const { id, rule, hooks } of this.#rules) {
      if (hooks[name] == null) continue;
      const report: Report = (finding) => {
        this.findings.add(id, rule, finding, place);
      };
      const ran = runUserCode(() => {
        call(hooks, report);
      });
      if (ran._tag === "Right") continue;
      if (currentEngine().stop.ends(ran.left)) throw ran.left;
      this.findings.threw(id, name, ran.left, place);
    }
  }
}

/** The stage of the last play of `handle`, with `read`: the engine measures it on the first
 * read. */
function stageOf(handle: RawChapter, read: () => StageFacts): Stage {
  const at = (k: number): TextFact | RegionFact => {
    const f = read();
    const found = k < f.texts.length ? f.texts[k] : f.regions[k - f.texts.length];
    if (found == null) throw new Error(`the engine gave the fact ${String(k)}, which the stage does not have`);
    return found;
  };
  return {
    get place() {
      return read().place;
    },
    get move() {
      return read().moves;
    },
    get frame() {
      return read().frame;
    },
    get camera() {
      return read().camera;
    },
    get margin() {
      return read().margin;
    },
    get safeArea() {
      return read().safeArea;
    },
    get noticeBand() {
      return read().noticeBand;
    },
    get captionBand() {
      return read().captionBand;
    },
    get texts() {
      return read().texts;
    },
    get regions() {
      return read().regions;
    },
    get arrows() {
      return read().arrows;
    },
    get pictures() {
      return read().pictures;
    },
    get shared() {
      return read().shared;
    },
    near(box, gap) {
      read();
      return [...handle.near(box, gap)].map(at);
    },
    textPairs(gap) {
      const f = read();
      return handle.textPairs(gap).map(([i, j]): readonly [TextFact, TextFact] => {
        const a = f.texts[i];
        const b = f.texts[j];
        if (a == null || b == null) throw new Error("the engine gave a pair of texts that the stage does not have");
        return [a, b];
      });
    },
  };
}

/** The rules of the order pass of one chapter (`aula check`): `play` after each animation,
 * `paragraph` after the last move of each paragraph, `chapter` at its end. */
export class OrderRules {
  readonly #run: Run;
  readonly #handle: RawChapter;
  readonly #plays: boolean;

  /** @internal */
  constructor(
    rules: Readonly<Record<string, Rule>>,
    handle: RawChapter,
    place: Location | undefined | null,
    language: NarrationLanguage,
  ) {
    this.#run = new Run(rules, place, language);
    this.#handle = handle;
    this.#plays = this.#run.has("play");
  }

  /** After an animation: the `play` hooks, with the stage now. A run with no `play` hook does not
   * measure the stage. */
  play(place: Location): void {
    if (!this.#plays) return;
    // The stage of this play: its scope closes after the hooks, as the next play changes it. The
    // close has nothing to close, so it ends at once.
    const lazies = Lazy.scope();
    const handle = this.#handle;
    const stage = stageOf(
      handle,
      lazies.sync((): StageFacts => handle.stage()),
    );
    this.#run.call("play", place, (hooks, report) => hooks.play?.(stage, report));
    void lazies[Symbol.asyncDispose]();
  }

  /** After the last move of paragraph `paragraph`. */
  paragraph(paragraph: ParagraphFacts, chapter: ChapterFacts): void {
    this.#run.call("paragraph", paragraph.place, (hooks, report) => hooks.paragraph?.(paragraph, chapter, report));
  }

  /** After the last paragraph. */
  chapter(chapter: ChapterFacts): void {
    this.#run.call("chapter", chapter.place, (hooks, report) => hooks.chapter?.(chapter, report));
  }

  get findings(): readonly Diagnostic[] {
    return this.#run.findings.list;
  }
}

/** The findings of the hooks of the narrator's clock of one chapter: `timedMove` for each move,
 * then `timedChapter` (not for the title card, `chapter` undefined). */
export function timedFindings(
  rules: Readonly<Record<string, Rule>>,
  moves: readonly TimedMove[],
  chapter: TimedChapter | undefined | null,
  language: NarrationLanguage,
): Diagnostic[] {
  const run = new Run(rules, chapter?.place, language);
  for (const move of moves) {
    run.call("timedMove", move.place, (hooks, report) => hooks.timedMove?.(move, report));
  }
  if (chapter != null) {
    run.call("timedChapter", chapter.place, (hooks, report) => hooks.timedChapter?.(chapter, report));
  }
  return run.findings.list;
}

/** The rules of `videos` for a hook that runs one time for all of them: each rule of the theme of any
 * of them (the first video with a rule of that id gives it). */
export function rulesOf(
  videos: readonly { readonly theme: { readonly rules: Readonly<Record<string, Rule>> } }[],
): Readonly<Record<string, Rule>> {
  const rules = new Map<string, Rule>();
  for (const video of videos) {
    for (const [id, rule] of Object.entries(video.theme.rules)) if (!rules.has(id)) rules.set(id, rule);
  }
  return Object.fromEntries(rules);
}

/** The findings of the `repository` hooks of the rules of `rules`, in the narration `language` of the
 * repository. It asks for the facts (`read`) only when a rule has the hook. */
export async function repositoryFindings(
  rules: Readonly<Record<string, Rule>>,
  language: NarrationLanguage,
  read: () => Promise<RepositoryFacts>,
): Promise<Diagnostic[]> {
  const run = new Run(rules, undefined, language);
  if (run.has("repository")) {
    const facts = await read();
    run.call("repository", undefined, (hooks, report) => hooks.repository?.(facts, report));
  }
  return run.findings.list;
}

/** The findings of the `playlist` hooks of the rules of `rules` on the videos of a checked folder,
 * in the narration `language` of the repository. Each finding gives its place (`at`). */
export function playlistFindings(
  rules: Readonly<Record<string, Rule>>,
  videos: readonly VideoFacts[],
  language: NarrationLanguage,
): Diagnostic[] {
  const run = new Run(rules, undefined, language);
  run.call("playlist", videos[0]?.place, (hooks, report) => hooks.playlist?.(videos, report));
  return run.findings.list;
}
