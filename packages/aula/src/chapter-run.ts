// Running a project's chapters on the engine, for the commands and the web app's
// in-browser build alike: reading one chapter and drawing it, with every failure turned into a
// diagnostic at its chapter line (`run.ts` of aula-engine).
import { currentEngine, currentRun, engine, openPass } from "./run-engine.ts";
import {
  type AulaChapter,
  type ChapterRun,
  type ChapterSlot,
  checkTimeline,
  checkTitleCard,
  drawTimeline,
  drawScene,
  sceneLeaves,
  type Leaf,
  drawTitle,
  openRun,
  readTimeline,
  type Scene,
  type SceneRun,
  weightNumber,
  type Weight,
  placed,
} from "./engine.ts";
import { card } from "./card.ts";
import { type AulaThumbnail, drawThumbnail } from "./thumbnail.ts";
import type { ResolvedVideo } from "./video.ts";
import { type Theme, theme as defaultTheme } from "./theme.ts";
import {
  AulaError,
  runUserCode,
  badReadings,
  assetName,
  type AssetPlace,
  isDiagnostic as isUnresolved,
  ownModule,
  resolveAsset,
  type ChapterResult,
  definedAt,
  diagnosticOf,
  error,
  type Color,
  type Host,
  isError,
  stackHost,
  type Diagnostic,
  type Location,
  type ChapterText,
  type Narration,
  type FontDefaults,
  type LoadedFont,
  type RoleFont,
  type SceneFile,
} from "aula-engine";

// The frames of this module are never the line of a use of a file.
ownModule(new Error("chapter-run.ts"));

/** Chapter `index` (from 1) of `project`. */
function chapterOf(project: Pick<ResolvedVideo, "title" | "chapters">, index: number): AulaChapter | Diagnostic {
  return (
    project.chapters[index - 1] ??
    error(`the video has chapters 1 to ${String(project.chapters.length)}; there is no chapter ${String(index)}`, {
      code: "no-chapter",
    })
  );
}

/** How aula reads a chapter. */
export interface ReadOptions {
  /** How aula reads the stack frames and names their files (default: V8 frames, each file
   * named by its path). */
  host?: Host | undefined | null;
}

/** The place `at` of the tree of the modules, as diagnostics name it. */
const placeOf = ({ file, line, col }: Location, host: Host): Location => ({ file: host.name(file) ?? file, line, col });

/** Where the files of a run of `project` are used: for chapter `index` (0 is the title card,
 * which runs with the project file) the places that the errors name. */
function assetPlace(
  project: Pick<ResolvedVideo, "place">,
  host: Host,
  index: number,
  chapterFrame: Location,
): AssetPlace {
  return {
    host,
    related: index === 0 ? [{ label: "title card of", location: placeOf(project.place, host) }] : [],
    fallback: chapterFrame,
  };
}

/** The fields of a video that its fonts come from. */
export type FontProject = Pick<ResolvedVideo, "theme" | "place" | "language">;

/** The font files of `project` in the engine's form, read with the host, and the problem of
 * each file that cannot be read, at the line that gave its path (`font-file`). A file that cannot
 * be read goes to the engine with its problem, so a text in its family names the file. */
function fontFiles(project: FontProject, host: Host): { files: LoadedFont[]; problems: Diagnostic[] } {
  const place = assetPlace(project, host, -1, project.place);
  const problems: Diagnostic[] = [];
  const files = project.theme.picture.fonts.map((font): LoadedFont => {
    const found = resolveAsset(currentRun().capabilities, place, font.file, null, "fonts");
    const written = assetName(host, font.file);
    const fail = (d: Diagnostic): LoadedFont["bytes"] => {
      problems.push({
        ...d,
        code: "font-file",
        hint: `give each face of a family one TTF or OTF file: fonts: [{ family, file, weight, style }]. ${d.hint ?? ""}`.trim(),
      });
      // The engine names the file before the problem.
      const problem = d.message.replace(/^fonts: /, "").replace(JSON.stringify(written), "");
      return { tag: "err", val: problem.replace(/\s+/g, " ").trim() };
    };
    let bytes: LoadedFont["bytes"];
    if (isUnresolved(found)) {
      bytes = fail(found);
    } else {
      bytes = { tag: "ok", val: found.read() };
    }
    return {
      family: font.family,
      ...(font.weight == null ? {} : { weight: weightNumber("fonts", font.weight) }),
      italic: font.style === "italic",
      path: isUnresolved(found) ? written : found.path,
      bytes,
    };
  });
  return { files, problems };
}

/** A role in the engine's form: its family and its weight. */
const roleFont = (family: string, weight: Weight): RoleFont => ({ family, weight: weightNumber("theme", weight) });

/** The family and the weight of each role in the engine's form, from `theme`. */
function roleFonts({ picture }: Theme): FontDefaults {
  return {
    body: roleFont(picture.bodyFont, picture.bodyWeight),
    heading: roleFont(picture.headingFont, picture.headingWeight),
    mono: roleFont(picture.monoFont, picture.monoWeight),
  };
}

/** Sets the fonts of `project` in the engine: its font files and the theme's font and weight of
 * each role, and the theme's ink. Gives the problems of the files and of the roles. */
function setFonts(project: FontProject, host: Host): { engine: string[]; files: Diagnostic[] } {
  const { files, problems } = fontFiles(project, host);
  const said = new Set(
    files.flatMap((f) => (f.bytes.tag === "err" ? [`${JSON.stringify(f.path)} ${f.bytes.val}`] : [])),
  );
  const found = engine().setFonts(files, roleFonts(project.theme));
  engine().setInk(project.theme.picture.ink);
  return { engine: found.filter((p) => !said.has(p)), files: problems };
}

/** The fonts of a run with no project: the roles of the default theme, with no font file. */
const NO_FONTS: FontDefaults = roleFonts(defaultTheme);

/** Clears the fonts and the ink of the engine at the end of the scope (`using`), also after an
 * error. */
const clearedFonts = (): Disposable => ({
  [Symbol.dispose]: () => {
    if (currentEngine().stop.error != null) return;
    engine().setFonts([], NO_FONTS);
    engine().setInk(defaultTheme.picture.ink);
  },
});

/** The problems of the fonts of `project`: it sets them in the engine, and clears them after. */
function fontProblems(project: FontProject, host: Host): { engine: string[]; files: Diagnostic[] } {
  using _cleared = clearedFonts();
  return setFonts(project, host);
}

/** Runs `f` with the fonts of `project` set in the engine, and clears them after it, as a chapter
 * run does: a run depends only on its own project. A text made outside the run (at the top of a
 * module) has the fonts of no project; the chapter refuses it when the project has fonts. Tests
 * use it to make objects with the fonts of a project outside a chapter. */
export function withProjectFonts<T>(project: FontProject, host: Host, f: () => T): T {
  using _cleared = clearedFonts();
  setFonts(project, host);
  return f();
}

/** The problems of the font files of the theme (`theme.picture.fonts`) and of its role fonts
 * (`headingFont`, `bodyFont` and `monoFont`), at the title of the video in `aula.json`: a file that is missing, too large
 * or not a font, two files for one face, and a theme family that is not given. `aula check`
 * gives them once for the project. A text in a family or a weight that has no file is an error
 * at the text. */
export function checkFonts(project: FontProject, options: ReadOptions): Diagnostic[] {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const location = placeOf(project.place, host);
  const problems = fontProblems(project, host);
  return [
    ...problems.files,
    ...problems.engine.map((problem) =>
      error(`fonts: ${problem}`, {
        location,
        hint: "give each face of a family one TTF or OTF file: fonts: [{ family, file, weight, style }]",
        code: "font-file",
      }),
    ),
  ];
}

/** The slot of a run of `project`: chapter `index` (from 1), or the title card (0) with the
 * place of the video as its file. Every run of a project has its slot from here, so `m.Image`, `embed`
 * and the fonts find their files by one rule in each chapter and on the title card. */
function projectSlot(
  project: Pick<ResolvedVideo, "chapters" | "theme" | "place" | "language">,
  index: number,
  host: Host,
): ChapterSlot {
  const chapter = index === 0 ? undefined : project.chapters[index - 1];
  const frame = chapter == null ? project.place : definedAt(chapter, host);
  const place = assetPlace(project, host, index, frame);
  return {
    number: index,
    count: project.chapters.length,
    source: frame.file,
    file: host.name(frame.file) ?? frame.file,
    frames: (e) => host.frames(e),
    language: project.language,
    asset: (file, used, use) => resolveAsset(currentRun().capabilities, place, file, used, use),
    assetName: (file) => assetName(host, file),
  };
}

/** The slot of a construct in the language of `project`. The host reads the files of `m.Image`. */
function sceneSlot(project: FontProject, host: Host): ChapterSlot {
  const place: AssetPlace = { host, related: [], fallback: undefined };
  return {
    number: 0,
    count: 1,
    source: "scene",
    file: "scene",
    frames: (e) => host.frames(e),
    language: project.language,
    asset: (file, used, use) => resolveAsset(currentRun().capabilities, place, file, used, use),
    assetName: (file) => assetName(host, file),
  };
}

/** The start of each run of the code of a video: a pass of a chapter or of the title card, a thumbnail, a construct. It sets the
 * files (`slot`), the fonts of `project`, the run and the random numbers, and runs `f`. At its end, also after an error,
 * the engine frees the objects of the run, and has the fonts of no project. */
function started<T>(project: FontProject, slot: ChapterSlot, host: Host, f: () => T): T {
  return withProjectFonts(project, host, () => {
    using _run = openRun();
    using _pass = openPass();
    using _chapterSlot = placed(slot);
    return f();
  });
}

/** Runs `f` as a run of `project` (`started`); a throw is a
 * diagnostic at the line of the file of `slot`, with the fields of `where`. A trap or a full call stack stops the engine:
 * its diagnostic is thrown. */
function attempt<T extends { diagnostics: Diagnostic[] }>(
  project: FontProject,
  slot: ChapterSlot,
  host: Host,
  where: Pick<Diagnostic, "chapter">,
  f: () => T,
): ChapterResult<T> {
  return started(project, slot, host, () => {
    const run = runUserCode(f);
    if (run._tag === "Left") {
      const thrown = diagnosticOf(currentRun().capabilities, run.left, slot.source, host);
      const diagnostic = { ...thrown, ...where };
      // A stopped engine draws no other chapter: the error ends the command.
      const { stop } = currentEngine();
      if (stop.ends(run.left)) throw stop.at(diagnostic);
      return { ok: false, diagnostics: [diagnostic] };
    }
    const { diagnostics } = run.right;
    return { ok: !diagnostics.some(isError), diagnostics, value: run.right };
  });
}

/** How aula draws a construct. */
export interface SceneOptions extends ReadOptions {
  /** The video that gives the fonts and the ink (default: those of the default theme). */
  project?: FontProject | undefined | null;
}

/** A construct with no video. */
const NO_PROJECT: FontProject = { theme: defaultTheme, place: { file: "scene", line: 1, col: 1 }, language: "en" };

/** Runs `f` as a run of a construct (`started`). */
function startedScene<T>(options: SceneOptions, f: (slot: ChapterSlot) => T): T {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const project = options.project ?? NO_PROJECT;
  const slot = sceneSlot(project, host);
  return started(project, slot, host, () => f(slot));
}

/** Draws `draw` as a Manim construct. `s.play` and `s.wait` run from t = 0 at 60 frames a
 * second, on frames of the colour `background`. There is no narration and no heading. An error is thrown. */
export const renderScene = (draw: (s: Scene) => void, background: Color, options: SceneOptions): SceneRun =>
  startedScene(options, (slot) => {
    const { diagnostics, ...run } = drawScene(draw, background, slot, undefined);
    const problem = diagnostics.find(isError);
    if (problem != null) throw new AulaError(problem);
    return run;
  });

/** The leaves of each frame of the scene that `renderScene` draws: the tests compare them. */
export const traceScene = (draw: (s: Scene) => void, background: Color, options: SceneOptions): Leaf[][] =>
  startedScene(options, (slot) => sceneLeaves(draw, background, slot));

/** Reads chapter `index` (from 1) of `project`: its text and its text problems, with no move
 * run. The paragraph checks run only when the chapter is checked (`checkChapter`). */
export function readChapter(
  project: Pick<ResolvedVideo, "localId" | "title" | "chapters" | "theme" | "place" | "language">,
  index: number,
  options: ReadOptions,
): ChapterResult<ChapterText> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  const run = attempt(project, slot, host, { chapter: index }, () => readTimeline(chapter, slot));
  return { ok: run.ok, diagnostics: run.diagnostics, value: run.value?.text };
}

/** How aula checks a chapter. */
export interface ChapterCheckOptions extends ReadOptions {
  /** The text of the chapter from its read (`readChapter`), when the caller read it: the check
   * does not read the chapter again. */
  text?: ChapterText | undefined | null;
}

/** Checks chapter `index` (0 is the title card) of `project`, as `aula check` does: it runs
 * the moves in list order with no clock and no narration, and gives the text problems, the
 * engine's checks of the picture after each animation, the kit findings and the paragraph
 * checks. With sync by construction, no check depends on the length of a `say`. */
export function checkChapter(
  project: Pick<ResolvedVideo, "localId" | "title" | "chapters" | "theme" | "place" | "language">,
  index: number,
  options: ChapterCheckOptions,
): ChapterResult<{ diagnostics: Diagnostic[] }> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const { theme } = project;
  if (index === 0) {
    const slot = projectSlot(project, 0, host);
    const at = placeOf(project.place, host);
    return attempt(project, slot, host, { chapter: 0 }, () => checkTitleCard(project.title, theme, slot, at));
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  return attempt(project, slot, host, { chapter: index }, () =>
    checkTimeline(chapter, theme, slot, (p) => host.exists(p), options.text),
  );
}

/** The problems of the shape of the lexicon of the theme (`theme.narration.lexicon`), at the title of the video
 * in `aula.json`: a reading with a key that is not `say`, or with no `say`. `aula check` gives them once for the project. The
 * narrator gives those of its words. */
export function checkLexicon(
  project: Pick<ResolvedVideo, "theme" | "place" | "language">,
  options: ReadOptions,
): Diagnostic[] {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const location = placeOf(project.place, host);
  return badReadings(project.theme.narration.lexicon).map(({ message, hint }) =>
    error(message, { code: "lexicon-shape", location, hint }),
  );
}

/** Draws `thumbnail` for the theme and the language of `video`, with
 * the font files of the theme: the scene of one frame. */
export function renderThumbnail(
  video: Pick<ResolvedVideo, "theme" | "language">,
  thumbnail: AulaThumbnail,
  options: ReadOptions,
): ChapterResult<SceneRun> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  // The thumbnail runs as the title card of a video with no chapter, at the `AulaThumbnail` call:
  // its files (`m.Image`) are found from its module, and the fonts are those of the theme.
  const { file, line, col } = definedAt(thumbnail, host);
  const project = { theme: video.theme, language: video.language, place: { file, line, col }, chapters: [] };
  const slot = projectSlot(project, 0, host);
  return attempt(project, slot, host, {}, () => drawThumbnail(thumbnail, video.theme, slot));
}

/** The default card of `project` with the text of an example: the title card, then the card of a chapter. A build has the
 * number and the heading of a chapter apart from its picture (crates/aula-check/src/snapshot.rs). A video with its own card
 * gives none: that card can be anything. An error is thrown. */
export function exampleCards(project: FontProject, options: ReadOptions): SceneFile[] {
  const { theme, language } = project;
  if (theme.picture.card !== card) return [];
  return [0, 1].map((chapter) => {
    const heading = { title: "Heading", chapter, count: 1, language, theme, start: 0, end: 1 };
    return renderScene((s) => card(s, heading), theme.picture.background, { ...options, project }).scene;
  });
}

/** How aula draws a chapter against a narration. */
export interface RenderOptions extends ReadOptions {
  /** The narration of this chapter: a cue for its heading and for each paragraph. */
  narration: Narration;
  /** Draw no frames: only the clock (the waits and the narration on the clock of the
   * picture). */
  lint?: boolean | undefined | null;
  /** Record every look and every key, and no description of an animation (default `false`).
   * Only the tests that compare the frames against this recording turn it on. */
  oracle?: boolean | undefined | null;
  /** Give the scene (default `true`). `aula check` reads no scene. */
  scene?: boolean | undefined | null;
}

/** Draws chapter `index` (0 is the title card) of `project` on its narration: its scene, its
 * length in frames, the waits of the narration and the warnings at the moves that the
 * narration waits for. */
export function renderChapter(
  project: Pick<ResolvedVideo, "localId" | "title" | "chapters" | "theme" | "place" | "language">,
  index: number,
  options: RenderOptions,
): ChapterResult<ChapterRun> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const { theme } = project;
  const drawing = {
    narration: options.narration,
    lint: options.lint ?? false,
    oracle: options.oracle ?? false,
    scene: options.scene ?? true,
    count: project.chapters.length + 1,
  };
  if (index === 0) {
    const slot = projectSlot(project, 0, host);
    const at = placeOf(project.place, host);
    return attempt(project, slot, host, { chapter: 0 }, () => drawTitle(project.title, theme, slot, at, drawing));
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  return attempt(project, slot, host, { chapter: index }, () => drawTimeline(chapter, theme, slot, drawing));
}
