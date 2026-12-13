// Running a project's chapters on the engine, for the CLI's runner (in Node) and the web app's
// in-browser build alike: reading one chapter and drawing it, with every failure
// turned into a diagnostic at its chapter line (an engine rule, a kit error, a JS error).
//
// The core keeps an Error at each call that needs a place, and the host reads its frames
// (`frames`) when the chapter runs: in Node, from the V8 text of its stack (`v8Frames`, the
// default); in the browser, the app maps the bundle's frames back to the checkout's files. The
// host also says how a frame's file is named in diagnostics (`name`). Frames that `name` drops
// (the engine, the runner) are glue, never a chapter place. It also says if a file exists
// (`exists`), for the paragraph checks.
import type { AulaChapter, ChapterRun, ChapterSlot, StackFrame } from "./engine.ts";
import type { ResolvedVideo } from "./video.ts";
import {
  checkTimeline,
  checkTitleCard,
  drawTimeline,
  drawScene,
  drawTitle,
  noticeBand,
  openRun,
  readTimeline,
  type Scene,
  type SceneRun,
  weightNumber,
  type Weight,
} from "./engine.ts";
import { type Theme, theme as defaultTheme } from "./theme.ts";
import { AulaError } from "./errors.ts";
import { engine, isComponentError } from "./load.ts";
import { hasPending, takePending } from "./host.ts";
import type { Diagnostic, Frame, Location, ChapterText, Narration } from "./text.ts";
import { runUserCode } from "./user-code.ts";
import { badReadings, lexiconEntries } from "./lexicon.ts";
import type { NarrationLanguage } from "./voices.ts";
import type { MediaSource } from "./media.ts";
import type { FontDefaults, LoadedFont, RoleFont } from "./generated/interfaces/aula-engine-engine.js";
import { assetName, type AssetPlace, isDiagnostic as isUnresolved, ownModule, resolveAsset } from "./asset.ts";

/** Sets the language of the narration in the engine from `project` (#1429), before its chapter
 * runs: the text rules under a `say` follow it. */
const setLanguage = (project: { readonly language: NarrationLanguage }): void => {
  engine.setNarrationLanguage(project.language);
};

export { importUserModule, runUserCode } from "./user-code.ts";
export type { Leaf, SceneRun } from "./engine.ts";
/** The mixer's types of the `music` interface: the sound of a cue, and the timeline of a chapter. */
export type { MixSound, MusicChapter } from "./generated/interfaces/aula-engine-music.js";

export type { StackFrame } from "./engine.ts";
export { MAX_CLIP_BYTES, MEDIA_FORMATS, megabytes, probeMedia } from "./media.ts";
export type { MediaInfo, MediaSource } from "./media.ts";

/** How a host reads stack frames and names their files. */
export interface Host {
  /** The frames of an error: of a call that the core keeps, or of a thrown error. The first
   * frame is the function that made the error. */
  frames(error: Error): StackFrame[];
  /** The name of a frame's file in diagnostics (a path from the workspace root), or undefined
   * for a frame that is not a workspace file. */
  name(file: string): string | undefined | null;
  /** True when `path`, from the working directory (as the paths in diagnostics are), is a
   * file. The rules of the theme get it (`ChapterFacts.exists`). The CLI reads the file
   * system; the web app has no files, and gives true. */
  exists(path: string): boolean;
  /** The file at `path` (from the root of the run, as `name` gives the paths, with
   * `node_modules/<name>/…` for a file of a package outside the root), or undefined when there is none: a picture,
   * a clip or a font (`resolveAsset`). A host with no files gives none. */
  media?: ((path: string) => MediaSource | undefined | null) | null | undefined;
}

// The frames of this module are never the line of a use of a file.
ownModule(new Error("run.ts"));

/** Frames per second of the scenes: the engine's rate (`engine.fps()`, which
 * `constants.test.ts` checks), as a value here: an import does not load the engine. */
export const FPS = 60;

/** `tts`: the narrator engine (tokens to audio), and `music`: the music bed, after
 * `loadEngine()`. */
export {
  compileEngineModules,
  engineMemoryBytes,
  engineModules,
  g2pData,
  initG2p,
  loadEngine,
  music,
  tts,
  useEngineModules,
  useG2pData,
} from "./load.ts";
/** MathJax for `m.MathTex`/`m.Tex`: await before the sync chapter code that may construct them. */
export { loadTex } from "./tex.ts";
/** The name of chapter 0, the title card. */
export const TITLE = "title";

/** The chapter names of a project in narration order: the title card, then the id of each
 * chapter. */
export function chapterNames(project: Pick<ResolvedVideo, "chapters">): string[] {
  return [TITLE, ...project.chapters.map((c) => c.id)];
}

/** The hint of a wrong name: `tsc` names the name and its line. */
const TSC = "run tsc: it finds wrong names before aula runs";

/** A frame's file: a `file:` URL as its path. A module loader names a file of an import with it, as
 * the frames name it. */
export function framePath(at: string): string {
  return at.startsWith("file:") ? decodeURIComponent(new URL(at).pathname) : at;
}

/** One line of a stack, as a frame: V8 (`at f (url:1:2)`) or SpiderMonkey/JavaScriptCore
 * (`f@url:1:2`), with `file:` URLs as paths. Null for a line that is not a frame. */
export function parseFrame(raw: string): StackFrame | null | undefined {
  const text = raw.trim();
  let fn = "";
  let at: string;
  if (text.startsWith("at ")) {
    const body = text.slice(3);
    const paren = /^(.*) \((.*)\)$/.exec(body);
    fn = paren?.[1] ?? "";
    at = paren?.[2] ?? body;
  } else {
    const place = text.search(/:\d+:\d+$/);
    if (place < 0) return null;
    const sign = text.lastIndexOf("@", place);
    if (sign < 0) return null;
    fn = text.slice(0, sign);
    at = text.slice(sign + 1);
  }
  const m = /^(.*):(\d+):(\d+)$/.exec(at);
  if (m?.[1] == null || m[2] == null || m[3] == null) return null;
  return {
    function: fn.replace(/^(async |new )/, ""),
    file: framePath(m[1]),
    line: Number(m[2]),
    col: Number(m[3]),
  };
}

/** The frames of an error from the text of its stack (Node), with `file:` URLs as paths. */
export function v8Frames(made: Error): StackFrame[] {
  const out: StackFrame[] = [];
  for (const raw of (made.stack ?? "").split("\n")) {
    const frame = parseFrame(raw);
    if (frame != null) out.push(frame);
  }
  return out;
}

/** The host of Node: V8 frames, each file named by its path, and each path taken as a file. */
const NODE: Host = { frames: v8Frames, name: (file) => file, exists: () => true };

/** The place of a define call (`AulaChapter`, `AulaVideo`): the frame of its caller, as
 * `host` reads it. */
export function definedAt(definition: { readonly call: Error }, host: Host = NODE): StackFrame {
  return host.frames(definition.call)[1] ?? { function: "", file: "", line: 0, col: 0 };
}

/** The location of a syntax error in an imported module: V8 and Node's TypeScript parser start
 * the stack with `file:line` (either a `file:` URL or an absolute path). */
function syntaxLocation(stack: string): { file: string; line: number } | undefined | null {
  const first = stack.split("\n")[0] ?? "";
  const m = /^((?:file:|\/)\S+?):(\d+)(?::\d+)?$/.exec(first);
  if (m?.[1] == null || m[2] == null) return undefined;
  return { file: framePath(m[1]), line: Number(m[2]) };
}

/** The value of `key` of `e`, when `e` is an object; undefined otherwise. */
export function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e != null ? Reflect.get(e, key) : undefined;
}

function stringOf(e: unknown, key: string): string | undefined | null {
  const v = propertyOf(e, key);
  return typeof v === "string" ? v : undefined;
}

/** An error diagnostic with its stable `code`: the text shows it as `error[<code>]:`, and
 * docs/agents/cli.md#finding-codes lists each code. */
export function error(
  message: string,
  more: { code: string; location?: Location | null | undefined; hint?: string | null | undefined },
): Diagnostic {
  const { location, hint, ...rest } = more;
  return {
    severity: "error",
    message,
    ...rest,
    ...(location == null ? {} : { location }),
    ...(hint == null ? {} : { hint }),
    stack: [],
    related: [],
  };
}

function isDiagnostic(v: unknown): v is Diagnostic {
  return typeof v === "object" && v != null && "message" in v && "severity" in v;
}

/** The engine's own diagnostic of a thrown value: a AulaError's, or the error of a WIT `result`
 * (jco throws it as a ComponentError). */
function engineDiagnostic(thrown: unknown): Diagnostic | undefined | null {
  if (thrown instanceof AulaError) return thrown.diagnostic;
  if (isComponentError(thrown) && isDiagnostic(thrown.payload)) return thrown.payload;
  return undefined;
}

/** The diagnostic of a thrown value: the first frame in the chapter file `chapterFile` (as the stack names
 * it) is the location, the workspace frames before it are the stack. When a callback threw inside
 * the engine call, that error is the one reported, with its own stack. */
export function diagnosticOf(value: unknown, chapterFile: string, host: Host): Diagnostic {
  const thrown = hasPending() ? takePending() : value;
  if (!(thrown instanceof Error)) {
    return error(`threw ${typeof thrown === "string" ? thrown : String(thrown)}, not an Error`, {
      code: "thrown",
      hint: "throw an Error: throw new Error(message)",
    });
  }
  const stack = thrown.stack ?? "";
  const named = (file: string): string => host.name(file) ?? file;
  const all = host.frames(thrown).filter((f) => host.name(f.file) != null);
  const primary = all.findIndex((f) => f.file === chapterFile);
  const own = engineDiagnostic(thrown);
  // An error of a define call with no place of its own is at the caller of that call.
  // An error that a module loader found is at its place (`AulaError.at`).
  const defined =
    thrown instanceof AulaError ? (thrown.call != null ? host.frames(thrown.call)[1] : thrown.at) : undefined;
  const at = primary >= 0 ? all[primary] : own != null ? defined : all[0];
  const kit: Frame[] = (primary >= 0 ? all.slice(0, primary) : all.slice(1)).map((f) => ({
    function: f.function,
    location: { file: named(f.file), line: f.line, col: f.col },
  }));
  let location: Location | undefined | null =
    at == null ? undefined : { file: named(at.file), line: at.line, col: at.col };
  let message = thrown.message;
  let hint = stringOf(thrown, "hint");
  let code = "thrown";
  const related: { label: string; location: Location }[] = [];
  if (own != null) {
    message = own.message;
    hint = own.hint;
    code = own.code ?? "engine-error";
    if (own.location != null) {
      if (location != null && (own.location.line !== location.line || own.location.file !== location.file)) {
        related.push({ label: "called at", location });
      }
      location = own.location;
    }
    related.push(...own.related);
  } else {
    if (thrown.name === "SyntaxError") {
      code = "syntax-error";
      const where = syntaxLocation(stack);
      if (where != null) location = { file: named(where.file), line: where.line, col: 0 };
      if (/does not provide an export named/.test(message)) {
        hint = TSC;
      } else {
        message = `syntax error: ${message}`;
      }
    } else if (thrown.name === "ReferenceError") {
      code = "reference-error";
      hint = TSC;
    } else if (thrown.name === "TypeError") {
      code = "type-error";
      if (/ is not a function/.test(message)) {
        hint = TSC;
      } else if (message.startsWith("Cannot read properties of")) {
        hint =
          "the value before the dot is undefined or null: check that it was made, or returned by the function that made it";
      }
    } else if (thrown.name === "RangeError") {
      code = "range-error";
      if (message.includes("call stack")) hint = "too much recursion or a loop that never ends";
    } else if (message.startsWith("unreachable")) {
      code = "unreachable";
      hint = "an engine bug, not a chapter error: report it with the chapter line";
    }
  }
  return {
    severity: "error",
    code,
    message,
    ...(location == null ? {} : { location }),
    stack: kit,
    ...(hint == null ? {} : { hint }),
    related,
  };
}

/** The result of a read or a drawing: `ok` is false when there are errors; `value` is there when the chapter
 * ran to its end. */
export interface ChapterResult<T> {
  ok: boolean;
  diagnostics: Diagnostic[];
  value?: T | undefined | null;
}

/** True for an error diagnostic. */
export const isError = (d: Diagnostic): boolean => d.severity === "error";

/** Runs one pass of a chapter (`renderChapter`, `readChapter`, `checkChapter`); a throw is a
 * diagnostic at the line of the chapter file `file`. At its end, also after an error, the
 * engine frees the chapter and the objects of the pass (`closeRun`). */
function attempt<T extends { diagnostics: Diagnostic[] }>(file: string, host: Host, f: () => T): ChapterResult<T> {
  using pass = openRun();
  const run = runUserCode(f);
  if (run._tag === "Left") return { ok: false, diagnostics: [diagnosticOf(run.left, file, host)] };
  return { ok: !run.right.diagnostics.some(isError), diagnostics: run.right.diagnostics, value: run.right };
}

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

/** The most bytes of one font file. */
const MAX_FONT_BYTES = 10 * 1024 * 1024;

/** The parts of a project that its fonts come from. */
type FontProject = Pick<ResolvedVideo, "theme" | "call" | "language">;

/** The font files of `project` in the engine's form, read with the host, and the problem of
 * each file that cannot be read, at the line that gave its path (`font-file`). A file that cannot
 * be read goes to the engine with its problem, so a text in its family names the file. */
function fontFiles(project: FontProject, host: Host): { files: LoadedFont[]; problems: Diagnostic[] } {
  const place = assetPlace(project, host, -1, definedAt(project, host));
  const problems: Diagnostic[] = [];
  const files = project.theme.picture.fonts.map((font): LoadedFont => {
    const found = resolveAsset(place, font.file, project.call, "fonts");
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
    } else if (found.size > MAX_FONT_BYTES) {
      bytes = fail(
        found.fail(
          "font-file",
          `fonts: ${JSON.stringify(found.path)} is larger than ${String(MAX_FONT_BYTES / 1024 / 1024)} MB`,
        ),
      );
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
 * each role, the theme's ink, and the notice band of a theme with a notice. Gives the problems of the files and of the roles. */
function setFonts(project: FontProject, host: Host): { engine: string[]; files: Diagnostic[] } {
  const { files, problems } = fontFiles(project, host);
  const said = new Set(
    files.flatMap((f) => (f.bytes.tag === "err" ? [`${JSON.stringify(f.path)} ${f.bytes.val}`] : [])),
  );
  const found = engine.setFonts(files, roleFonts(project.theme));
  engine.setInk(project.theme.picture.ink);
  engine.setNoticeBand(noticeBand(project.theme));
  return { engine: found.filter((p) => !said.has(p)), files: problems };
}

/** The fonts of a run with no project: the roles of the default theme, with no font file. */
const NO_FONTS: FontDefaults = roleFonts(defaultTheme);

/** Clears the fonts, the ink and the notice band of the engine at the end of the scope (`using`), also after an
 * error. */
const clearedFonts = (): Disposable => ({
  [Symbol.dispose]: () => {
    engine.setFonts([], NO_FONTS);
    engine.setInk(defaultTheme.picture.ink);
    engine.setNoticeBand(0);
  },
});

/** The problems of the fonts of `project`: it sets them in the engine, and clears them after. */
function fontProblems(project: FontProject, host: Host): { engine: string[]; files: Diagnostic[] } {
  using cleared = clearedFonts();
  return setFonts(project, host);
}

/** Runs `f` with the fonts of `project` set in the engine, and clears them after it: a run
 * depends only on its own project. A text made outside the run (at the top of a module) has the
 * fonts of no project; the chapter refuses it when the project has fonts. */
function withFonts<T>(project: FontProject, host: Host, f: () => T): T {
  using cleared = clearedFonts();
  setFonts(project, host);
  return f();
}

/** Runs `f` with the fonts of `project` set in the engine, as a chapter run does, and clears
 * them after it. Tests use it to make objects with the fonts of a project outside a chapter. */
export function withProjectFonts<T>(project: FontProject, host: Host, f: () => T): T {
  return withFonts(project, host, f);
}

/** The problems of the font files of the theme (`theme.picture.fonts`) and of its role fonts
 * (`headingFont`, `bodyFont` and `monoFont`), at the `AulaVideo` call: a file that is missing, too large
 * or not a font, two files for one face, and a theme family that is not given. `aula check`
 * gives them once for the project. A text in a family or a weight that has no file is an error
 * at the text. */
export function checkFonts(project: FontProject, options: ReadOptions = {}): Diagnostic[] {
  const host = options.host ?? NODE;
  const location = placeOf(project, host);
  const problems = fontProblems(project, host);
  return [
    ...problems.files,
    ...problems.engine.map((problem) =>
      error(`fonts: ${problem}`, {
        location,
        hint: "give each face of a family one TTF or OTF file: fonts: [{ family, path, weight, style }]",
        code: "font-file",
      }),
    ),
  ];
}

/** The slot of a run of `project`: chapter `index` (from 1), or the title card (0) with the
 * project file as its file. Every run of a project has its slot from here, so `m.Image`, `embed`
 * and the fonts find their files by one rule in each chapter and on the title card. */
export function projectSlot(
  project: Pick<ResolvedVideo, "chapters" | "theme" | "call">,
  index: number,
  host: Host,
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
    lexicon: chapter == null ? [] : lexiconEntries(project.theme.narration.lexicon),
    asset: (file, used, use) => resolveAsset(place, file, used, use),
    assetName: (file) => assetName(host, file),
  };
}

/** Draws `draw` as a Manim construct. `s.play` and `s.wait` run from t = 0 at 60 frames a
 * second, on a black background. There is no project, no narration and no heading. The host
 * reads the files of `m.Image` (by default, the file system of Node). */
export function renderScene(draw: (s: Scene) => void, options: ReadOptions = {}): SceneRun {
  const host = options.host ?? NODE;
  const place: AssetPlace = { host, related: [], fallback: undefined };
  return drawScene(draw, {
    number: 0,
    count: 1,
    source: "scene",
    file: "scene",
    frames: (e) => host.frames(e),
    lexicon: [],
    asset: (file, used, use) => resolveAsset(place, file, used, use),
    assetName: (file) => assetName(host, file),
  });
}

/** Reads chapter `index` (from 1) of `project`: its text and its text problems, with no move
 * run. The paragraph checks run only when the chapter is checked (`checkChapter`). */
export function readChapter(
  project: Pick<ResolvedVideo, "title" | "chapters" | "theme" | "call" | "language">,
  index: number,
  options: ReadOptions = {},
): ChapterResult<ChapterText> {
  setLanguage(project);
  const host = options.host ?? NODE;
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  const run = withFonts(project, host, () => attempt(slot.source, host, () => readTimeline(chapter, slot)));
  return { ok: run.ok, diagnostics: run.diagnostics, value: run.value?.text };
}

/** Checks chapter `index` (0 is the title card) of `project`, as `aula check` does: it runs
 * the moves in list order with no clock and no narration, and gives the text problems, the
 * engine's checks of the picture after each animation, the kit findings and the paragraph
 * checks. With sync by construction, no check depends on the length of a `say`. */
export function checkChapter(
  project: Pick<ResolvedVideo, "title" | "chapters" | "theme" | "call" | "language">,
  index: number,
  options: ReadOptions = {},
): ChapterResult<{ diagnostics: Diagnostic[] }> {
  setLanguage(project);
  const host = options.host ?? NODE;
  const { theme } = project;
  if (index === 0) {
    const slot = projectSlot(project, 0, host);
    const at = placeOf(project, host);
    return withFonts(project, host, () =>
      attempt(slot.source, host, () => checkTitleCard(project.title, theme, slot, at)),
    );
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  return withFonts(project, host, () =>
    attempt(slot.source, host, () => checkTimeline(chapter, theme, slot, (p) => host.exists(p))),
  );
}

/** The problems of the lexicon of the theme (`theme.narration.lexicon`), at the `AulaVideo`
 * call: a reading with the wrong shape (a key that is not `say` or `phonemes`, a provider in
 * `phonemes` that does not read phonemes, no `say` and no phonemes), a key that is not one word,
 * an empty `say`, and a phoneme that is not in Kokoro's token table. `aula check` gives them
 * once for the project. A chapter leaves out an entry with a problem. */
export function checkLexicon(
  project: Pick<ResolvedVideo, "theme" | "call" | "language">,
  options: ReadOptions = {},
): Diagnostic[] {
  setLanguage(project);
  const host = options.host ?? NODE;
  const frame = definedAt(project, host);
  const location = { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
  const { lexicon } = project.theme.narration;
  const shapes = badReadings(lexicon).map(({ message, hint }) =>
    error(message, { code: "lexicon-shape", location, hint }),
  );
  return [...shapes, ...engine.checkLexicon(location, lexiconEntries(lexicon))];
}

/** The problems of the `pronounce` words of the project title (``AulaVideo({ id: "video", title: say`…` })``),
 * at the line of its `say`: the problems that a `say` item with the same text gives (the written
 * part is not one word, a phoneme is not in Kokoro's token table, the reading has no
 * phonemes). `aula check` gives them once for the project. A plain string has none. */
export function checkTitle(
  project: Pick<ResolvedVideo, "titleParts" | "titleCall" | "call" | "language">,
  options: ReadOptions = {},
): Diagnostic[] {
  setLanguage(project);
  const host = options.host ?? NODE;
  const at = definedAt(project, host);
  const frame = host.frames(project.titleCall).find((f) => f.file === at.file) ?? at;
  const location = { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
  return engine.checkTitle(location, [...project.titleParts]);
}

/** How aula draws a chapter against a narration. */
export interface RenderOptions extends ReadOptions {
  /** The narration of this chapter: a cue for its heading and for each paragraph. */
  narration: Narration;
  /** Draw no frames: only the clock (the waits and the narration on the clock of the
   * picture). */
  lint?: boolean | undefined | null;
  /** Leave out the linear keys of the scene that the sampler interpolates to within a small
   * error (default `true`). Only the test of that rule turns it off. */
  prune?: boolean | undefined | null;
  /** Record every look and every key, and no description of an animation (default `false`).
   * Only the tests that compare the frames against this recording turn it on. */
  oracle?: boolean | undefined | null;
}

/** Draws chapter `index` (0 is the title card) of `project` on its narration: its scene, its
 * length in frames, the waits of the narration and the warnings at the moves that the
 * narration waits for. */
export function renderChapter(
  project: Pick<ResolvedVideo, "title" | "chapters" | "theme" | "call" | "language">,
  index: number,
  options: RenderOptions,
): ChapterResult<ChapterRun> {
  setLanguage(project);
  const host = options.host ?? NODE;
  const drawing = {
    narration: options.narration,
    lint: options.lint ?? false,
    prune: options.prune ?? true,
    oracle: options.oracle ?? false,
    count: project.chapters.length + 1,
  };
  const { theme } = project;
  if (index === 0) {
    const slot = projectSlot(project, 0, host);
    const at = placeOf(project, host);
    return withFonts(project, host, () =>
      attempt(slot.source, host, () => drawTitle(project.title, theme, slot, at, drawing)),
    );
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  return withFonts(project, host, () => attempt(slot.source, host, () => drawTimeline(chapter, theme, slot, drawing)));
}
