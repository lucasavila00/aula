// Running a project's chapters on the engine, for the commands and the web app's
// in-browser build alike: reading one chapter and drawing it, with every failure turned into a
// diagnostic at its chapter line (`run.ts` of aula-engine).
import { currentEngine, currentRun, engine, runLexicon, openPass, writtenLexicon } from "./run-engine.ts";
import {
  type AulaChapter,
  type ChapterRun,
  type ChapterSlot,
  checkTimeline,
  checkTitleCard,
  drawTimeline,
  drawScene,
  drawTitle,
  noticeText,
  openRun,
  readTimeline,
  type Scene,
  type SceneRun,
  timelineClips,
  weightNumber,
  type Weight,
  walkTimeline,
} from "./engine.ts";
import { drawThumbnail, invalidThumbnail, isAulaThumbnail } from "./thumbnail.ts";
import type { ResolvedVideo } from "./video.ts";
import { type Theme, theme as defaultTheme } from "./theme.ts";
import {
  runUserCode,
  badReadings,
  lexiconEntries,
  catalogLanguage,
  assetName,
  type AssetPlace,
  isDiagnostic as isUnresolved,
  ownModule,
  resolveAsset,
  type ChapterResult,
  definedAt,
  diagnosticOf,
  error,
  type Host,
  isError,
  stackHost,
  type StackFrame,
  type Diagnostic,
  type Location,
  type ChapterText,
  type Narration,
  type FontDefaults,
  type LoadedFont,
  type RoleFont,
} from "aula-engine";

// The frames of this module are never the line of a use of a file.
ownModule(new Error("chapter-run.ts"));

/** What a pass over the code of a chapter or of a thumbnail gives: `T`, and whether that code made a formula. */
export type Passed<T> = T & { formula: boolean };

/** Runs one pass of a chapter (`renderChapter`, `readChapter`, `checkChapter`); a throw is a
 * diagnostic at the line of the chapter file `file`, with the prefix `where`. At its end, also after an error, the
 * engine frees the chapter and the objects of the pass (`closeRun`). A trap or a full call stack stops the engine:
 * its diagnostic is thrown. */
function attempt<T extends { diagnostics: Diagnostic[] }>(
  file: string,
  host: Host,
  where: string,
  f: () => T,
): ChapterResult<Passed<T>> {
  using _run = openRun();
  using pass = openPass();
  const run = runUserCode(f);
  if (run._tag === "Left") {
    const thrown = diagnosticOf(currentRun().capabilities, run.left, file, host);
    const diagnostic = { ...thrown, message: `${where}: ${thrown.message}` };
    // A stopped engine draws no other chapter: the error ends the command.
    const { stop } = currentEngine();
    if (stop.ends(run.left)) throw stop.at(diagnostic);
    return { ok: false, diagnostics: [diagnostic] };
  }
  const { diagnostics } = run.right;
  return { ok: !diagnostics.some(isError), diagnostics, value: { ...run.right, formula: pass.formula } };
}

/** The prefix of an error that chapter `index` of `project` throws: the number that the commands take and the
 * chapter list shows (0 is the title card). */
const chapterPart = ({ id }: Pick<ResolvedVideo, "id">, index: number): string =>
  `video ${id}, chapter ${String(index)}`;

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

/** The place of the define call of `definition` as diagnostics name it. */
function placeOf(definition: { readonly call: Error }, host: Host): Location {
  const frame = definedAt(definition, host);
  return { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
}

/** Where the files of a run of `project` are used: for chapter `index` (0 is the title card,
 * which runs with the project file) the places that the errors name. */
function assetPlace(
  project: Pick<ResolvedVideo, "call">,
  host: Host,
  index: number,
  chapterFrame: StackFrame,
): AssetPlace {
  return {
    host,
    related: index === 0 ? [{ label: "title card of", location: placeOf(project, host) }] : [],
    fallback: chapterFrame,
  };
}

/** The parts of a project that its fonts come from. */
/** The fields of a video that its fonts come from. */
export type FontProject = Pick<ResolvedVideo, "theme" | "call" | "language">;

/** The font files of `project` in the engine's form, read with the host, and the problem of
 * each file that cannot be read, at the line that gave its path (`font-file`). A file that cannot
 * be read goes to the engine with its problem, so a text in its family names the file. */
function fontFiles(project: FontProject, host: Host): { files: LoadedFont[]; problems: Diagnostic[] } {
  const place = assetPlace(project, host, -1, definedAt(project, host));
  const problems: Diagnostic[] = [];
  const files = project.theme.picture.fonts.map((font): LoadedFont => {
    const found = resolveAsset(currentRun().capabilities, place, font.file, project.call, "fonts");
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
      ...(font.weight == null ? {} : { weight: weightNumber("AulaVideo", font.weight) }),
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
 * (`headingFont`, `bodyFont` and `monoFont`), at the `AulaVideo` call: a file that is missing, too large
 * or not a font, two files for one face, and a theme family that is not given. `aula check`
 * gives them once for the project. A text in a family or a weight that has no file is an error
 * at the text. */
export function checkFonts(project: FontProject, options: ReadOptions): Diagnostic[] {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const location = placeOf(project, host);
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
 * project file as its file. Every run of a project has its slot from here, so `m.Image`, `embed`
 * and the fonts find their files by one rule in each chapter and on the title card. With `written`, the chapter
 * is only drawn: it has the lexicon `written` of the engine, which reads no word and needs no G2P. */
function projectSlot(
  project: Pick<ResolvedVideo, "chapters" | "theme" | "call" | "language">,
  index: number,
  host: Host,
  written: boolean,
): ChapterSlot {
  const chapter = index === 0 ? undefined : project.chapters[index - 1];
  const frame = definedAt(chapter ?? project, host);
  const place = assetPlace(project, host, index, frame);
  return {
    number: index,
    count: project.chapters.length,
    source: frame.file,
    file: host.name(frame.file) ?? frame.file,
    frames: (e) => host.frames(e),
    language: project.language,
    lexicon: chapter == null ? undefined : written ? writtenLexicon() : runLexicon(project),
    asset: (file, used, use) => resolveAsset(currentRun().capabilities, place, file, used, use),
    assetName: (file) => assetName(host, file),
  };
}

/** Draws `draw` as a Manim construct. `s.play` and `s.wait` run from t = 0 at 60 frames a
 * second, on a black background. There is no project, no narration and no heading. The host
 * reads the files of `m.Image`. */
export function renderScene(draw: (s: Scene) => void, options: ReadOptions): SceneRun {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const place: AssetPlace = { host, related: [], fallback: undefined };
  return drawScene(draw, {
    number: 0,
    count: 1,
    source: "scene",
    file: "scene",
    frames: (e) => host.frames(e),
    // A Manim construct has no narration: no `say` reads the language.
    language: "en",
    lexicon: undefined,
    asset: (file, used, use) => resolveAsset(currentRun().capabilities, place, file, used, use),
    assetName: (file) => assetName(host, file),
  });
}

/** Reads chapter `index` (from 1) of `project`: its text and its text problems, with no move
 * run. The paragraph checks run only when the chapter is checked (`checkChapter`). */
export function readChapter(
  project: Pick<ResolvedVideo, "id" | "title" | "chapters" | "theme" | "call" | "language">,
  index: number,
  options: ReadOptions,
): ChapterResult<ChapterText> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host, false);
  const run = withProjectFonts(project, host, () =>
    attempt(slot.source, host, chapterPart(project, index), () => readTimeline(chapter, slot)),
  );
  return { ok: run.ok, diagnostics: run.diagnostics, value: run.value?.text };
}

/** The files that chapter `index` (from 1) of `project` plays: the clip and the picture of each `embed`, by their
 * paths from the repository. */
export function chapterClips(
  project: Pick<ResolvedVideo, "id" | "title" | "chapters" | "theme" | "call" | "language">,
  index: number,
  options: ReadOptions,
): ChapterResult<{ clips: string[]; diagnostics: Diagnostic[] }> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host, false);
  return withProjectFonts(project, host, () =>
    attempt(slot.source, host, chapterPart(project, index), () => ({
      clips: timelineClips(chapter, slot),
      diagnostics: [],
    })),
  );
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
  project: Pick<ResolvedVideo, "id" | "title" | "chapters" | "theme" | "call" | "language">,
  index: number,
  options: ChapterCheckOptions,
): ChapterResult<{ diagnostics: Diagnostic[] }> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const { theme } = project;
  if (index === 0) {
    const slot = projectSlot(project, 0, host, false);
    const at = placeOf(project, host);
    return withProjectFonts(project, host, () =>
      attempt(slot.source, host, chapterPart(project, 0), () => checkTitleCard(project.title, theme, slot, at)),
    );
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host, false);
  return withProjectFonts(project, host, () =>
    attempt(slot.source, host, chapterPart(project, index), () =>
      checkTimeline(chapter, theme, slot, (p) => host.exists(p), options.text),
    ),
  );
}

/** The problems of the lexicon of the theme (`theme.narration.lexicon`), at the `AulaVideo`
 * call: a reading with the wrong shape (a key that is not `say` or `phonemes`, a family in
 * `phonemes` that does not read phonemes, no `say` and no phonemes), a key that is not one word,
 * an empty `say`, and a phoneme that the voices do not read. `aula check` gives them
 * once for the project. A chapter leaves out an entry with a problem. */
export function checkLexicon(
  project: Pick<ResolvedVideo, "theme" | "call" | "language">,
  options: ReadOptions,
): Diagnostic[] {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const frame = definedAt(project, host);
  const location = { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
  const { lexicon } = project.theme.narration;
  const shapes = badReadings(lexicon).map(({ message, hint }) =>
    error(message, { code: "lexicon-shape", location, hint }),
  );
  return [...shapes, ...runLexicon(project).problems(location)];
}

/** The place of the project title: the line of its `say`, or of the `AulaVideo` call. */
export function titlePlace(project: Pick<ResolvedVideo, "titleCall" | "call">, options: ReadOptions): Location {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const at = definedAt(project, host);
  const frame = host.frames(project.titleCall).find((f) => f.file === at.file) ?? at;
  return { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
}

/** The problems of the project title (``AulaVideo({ id: "video", title: say`…` })``),
 * at the line of its `say`: the problems that a `say` item with the same text gives (the written
 * part is not one word, the voices do not read a phoneme, the reading has no
 * phonemes, a sentence is too long). `aula check` gives them once for the project. A plain string has none. */
export function checkTitle(
  project: Pick<ResolvedVideo, "titleParts" | "titleCall" | "call" | "language" | "theme">,
  options: ReadOptions,
): Diagnostic[] {
  const lexicon = lexiconEntries(project.theme.narration.lexicon);
  return engine().checkTitle(project.language, titlePlace(project, options), [...project.titleParts], lexicon);
}

/** Check the resolved narrator settings once per video, without loading a voice. */
export function checkNarrator(
  project: Pick<ResolvedVideo, "theme" | "language" | "call">,
  options: ReadOptions,
): Diagnostic[] {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const location = placeOf(project, host);
  const catalog = currentEngine().catalog;
  const { voices } = catalog;
  const language = catalogLanguage(catalog, project.language);
  const { defaultVoice } = language;
  const { narrator, prebuiltVoices } = project.theme.narration;
  const problems: Diagnostic[] = [];
  if (prebuiltVoices != null && !prebuiltVoices.includes(narrator)) {
    problems.push(
      error(`AulaVideo: theme.narration.prebuiltVoices must include ${JSON.stringify(narrator)}`, {
        code: "narrator-not-prebuilt",
        location,
        hint: "include the initial narrator or omit prebuiltVoices",
      }),
    );
  }
  for (const value of new Set([narrator, ...(prebuiltVoices ?? [])])) {
    const field = value === narrator ? "narrator" : "prebuiltVoices";
    const voice = voices.find((each) => each.id === value);
    if (voice == null) {
      problems.push(
        error(`AulaVideo: theme.narration.${field}: ${JSON.stringify(value)} is not a voice of aula`, {
          code: "voice-unknown",
          location,
          hint: `give one of the voices: ${voices.map((each) => JSON.stringify(each.id)).join(", ")}; or leave it out for ${JSON.stringify(defaultVoice)}`,
        }),
      );
      continue;
    }
    if (!language.locales.includes(voice.locale)) {
      const tag = language.tag;
      const spoken = voices.filter((each) => language.locales.includes(each.locale));
      const fitting = [
        ...spoken.filter((each) => each.id === defaultVoice),
        ...spoken.filter((each) => each.id !== defaultVoice),
      ]
        .map((each) => JSON.stringify(each.id))
        .join(", ");
      problems.push(
        error(`AulaVideo: theme.narration.${field}: ${JSON.stringify(value)} cannot speak a ${tag} video`, {
          code: "voice-language",
          location,
          hint: `give a voice of ${tag}: ${fitting}`,
        }),
      );
    }
  }
  return problems;
}

/** Draws the thumbnail of a video: `module` is the module that its `thumbnail` imports (its
 * default export is an `AulaThumbnail`), drawn for the theme and the language of `video`, with
 * the font files of the theme: the scene of one frame. A module that gives no `AulaThumbnail` is
 * `thumbnail-invalid` at the `AulaVideo` call `video.call`. An error that its code throws has the
 * prefix `video <id>, thumbnail: `. */
export function renderThumbnail(
  video: Pick<ResolvedVideo, "id" | "theme" | "language" | "call">,
  module: unknown,
  options: ReadOptions,
): ChapterResult<Passed<SceneRun>> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const thumbnail: unknown = typeof module === "object" && module != null ? Reflect.get(module, "default") : undefined;
  if (!isAulaThumbnail(thumbnail)) {
    const { diagnostic } = invalidThumbnail(null);
    return {
      ok: false,
      diagnostics: [{ ...diagnostic, location: placeOf({ call: video.call }, host) }],
    };
  }
  // The thumbnail runs as the title card of a video with no chapter, at the `AulaThumbnail` call:
  // its files (`m.Image`) are found from its module, and the fonts are those of the theme.
  const project = { theme: video.theme, language: video.language, call: thumbnail.call, chapters: [] };
  const slot = projectSlot(project, 0, host, false);
  return withProjectFonts(project, host, () =>
    attempt(slot.source, host, `video ${video.id}, thumbnail`, () => ({
      ...drawThumbnail(thumbnail, video.theme, slot),
      diagnostics: [],
    })),
  );
}

/** How aula draws a chapter against a narration. */
export interface RenderOptions extends ReadOptions {
  /** The narration of this chapter: a cue for its heading and for each paragraph. */
  narration: Narration;
  /** The voice that speaks this chapter: its notice (`run-notice` of the catalog) is the notice
   * of the run, with the notice of the video. */
  voice: string;
  /** Draw no frames: only the clock (the waits and the narration on the clock of the
   * picture). */
  lint?: boolean | undefined | null;
  /** Leave out the linear keys of the scene that the sampler interpolates to within a small
   * error (default `true`). Only the test of that rule turns it off. */
  prune?: boolean | undefined | null;
  /** Record every look and every key, and no description of an animation (default `false`).
   * Only the tests that compare the frames against this recording turn it on. */
  oracle?: boolean | undefined | null;
  /** Only draw (default `false`): no rule of the theme runs, nothing measures the scene, and no word gets a reading, so it needs no G2P. The
   * player draws so: its narration has the words to speak. */
  drawOnly?: boolean | undefined | null;
}

/** `project` with no rule of its theme. */
const unruled = <P extends Pick<ResolvedVideo, "theme">>(project: P): P => ({
  ...project,
  theme: { ...project.theme, rules: {} },
});

/** Runs the moves of chapter `index` (0 is the title card) of `project` with no clock and no frames, so that the
 * host sees the files that they ask for. It only draws, as `drawOnly` of `RenderOptions`. */
export function walkChapter(
  project: Pick<ResolvedVideo, "id" | "title" | "chapters" | "theme" | "call" | "language">,
  index: number,
  options: ReadOptions,
): ChapterResult<{ diagnostics: Diagnostic[] }> {
  if (index === 0) return checkChapter(unruled(project), 0, options);
  const host = options.host ?? stackHost(currentRun().capabilities);
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host, true);
  return withProjectFonts(project, host, () =>
    attempt(slot.source, host, chapterPart(project, index), () => {
      walkTimeline(chapter, project.theme, slot);
      return { diagnostics: [] };
    }),
  );
}

/** Draws chapter `index` (0 is the title card) of `project` on its narration: its scene, its
 * length in frames, the waits of the narration and the warnings at the moves that the
 * narration waits for. */
export function renderChapter(
  project: Pick<ResolvedVideo, "id" | "title" | "chapters" | "theme" | "call" | "language">,
  index: number,
  options: RenderOptions,
): ChapterResult<Passed<ChapterRun>> {
  const host = options.host ?? stackHost(currentRun().capabilities);
  const drawOnly = options.drawOnly ?? false;
  const { theme } = drawOnly ? unruled(project) : project;
  const notice = currentEngine().site.runNotice(options.voice, noticeText(theme.picture.notice));
  const drawing = {
    narration: options.narration,
    notice,
    lint: options.lint ?? false,
    weigh: !drawOnly && options.lint !== true,
    prune: options.prune ?? true,
    oracle: options.oracle ?? false,
    count: project.chapters.length + 1,
  };
  if (index === 0) {
    const slot = projectSlot(project, 0, host, false);
    const at = placeOf(project, host);
    return withProjectFonts(project, host, () =>
      attempt(slot.source, host, chapterPart(project, 0), () => drawTitle(project.title, theme, slot, at, drawing)),
    );
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host, drawOnly);
  return withProjectFonts(project, host, () =>
    attempt(slot.source, host, chapterPart(project, index), () => drawTimeline(chapter, theme, slot, drawing)),
  );
}
