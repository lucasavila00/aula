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
import type { ChapterDefinition, ChapterRun, ChapterSlot, ProjectDefinition, StackFrame } from "./engine.ts";
import {
  checkRows,
  checkTitleCard,
  drawRows,
  drawScene,
  drawTitle,
  openRun,
  readRows,
  type Scene,
  type SceneRun,
  weightNumber,
  type Weight,
} from "./engine.ts";
import { card as defaultCard } from "./card.ts";
import { type Theme, theme as defaultTheme } from "./theme.ts";
import { AulaError } from "./errors.ts";
import { engine, isComponentError } from "./load.ts";
import { hasPending, takePending } from "./host.ts";
import type { Diagnostic, Frame, Location, ChapterText, Narration } from "./text.ts";
import { runUserCode } from "./user-code.ts";
import { badReadings, lexiconEntries } from "./lexicon.ts";
import type { MediaSource } from "./media.ts";
import type { FontDefaults, FontFile, RoleFont } from "./generated/interfaces/aula-engine-engine.js";
import {
  type AssetPlace,
  type AssetUse,
  isAsset,
  isDiagnostic as isUnresolved,
  ownModule,
  resolveAsset,
} from "./asset.ts";

export { importUserModule, runUserCode } from "./user-code.ts";
export type { Leaf, SceneRun } from "./engine.ts";
export { ASSET_EXTENSIONS, isAssetFile } from "./asset.ts";
/** The mixer's types of the `music` interface: the sound of a cue, and the timeline of a chapter. */
export type { MixSound, MusicChapter } from "./generated/interfaces/aula-engine-music.js";

export type { StackFrame } from "./engine.ts";
export { MAX_CLIP_BYTES, MEDIA_FORMATS, probeMedia } from "./media.ts";
export type { MediaInfo, MediaSource } from "./media.ts";

/** How a host reads stack frames and names their files. */
export interface Host {
  /** The frames of an error: of a call that the core keeps, or of a thrown error. The first
   * frame is the function that made the error. */
  frames(error: Error): StackFrame[];
  /** The name of a frame's file in diagnostics (a path from the workspace root), or undefined
   * for a frame that is not a workspace file. */
  name(file: string): string | undefined;
  /** True when `path`, from the working directory (as the paths in diagnostics are), is a
   * file. The paragraph checks get it (`CheckedChapter.exists`). The CLI reads the file
   * system; the web app has no files, and gives true. */
  exists(path: string): boolean;
  /** The owner root of the source file `file` (a frame's file): the folder of its package, as a
   * path from the root of the run ("" for the root), and `file` from the root of the run (as
   * `name` gives it). A file of a package in `node_modules` is `node_modules/<name>/…`.
   * Undefined for aula's own files. A host that leaves it out has each file in the root. The
   * project folder is the owner root of the project's own files (`resolveAsset`). */
  owner?(file: string): { root: string; file: string } | undefined;
  /** The file at `path` (from the root of the run, as `name` gives the paths, with
   * `node_modules/<name>/…` for a file of a package), or undefined when there is none: a picture,
   * a clip or a font (`resolveAsset`). A host with no files gives none. */
  media?(path: string): MediaSource | undefined;
}

// The frames of this module are never the file that gives a path.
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
export function chapterNames(project: Pick<ProjectDefinition, "chapters">): string[] {
  return [TITLE, ...project.chapters.map((c) => c.id)];
}

/** The hint of a wrong name: `tsc` names the name and its line. */
const TSC = "run tsc: it finds wrong names before aula runs";

/** A frame's file: a `file:` URL as its path. */
function framePath(at: string): string {
  return at.startsWith("file:") ? decodeURIComponent(new URL(at).pathname) : at;
}

/** One line of a stack, as a frame: V8 (`at f (url:1:2)`) or SpiderMonkey/JavaScriptCore
 * (`f@url:1:2`), with `file:` URLs as paths. Null for a line that is not a frame. */
export function parseFrame(raw: string): StackFrame | null {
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
  if (m?.[1] === undefined || m[2] === undefined || m[3] === undefined) return null;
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
    if (frame !== null) out.push(frame);
  }
  return out;
}

/** The host of Node: V8 frames, each file named by its path, and each path taken as a file. */
const NODE: Host = { frames: v8Frames, name: (file) => file, exists: () => true };

/** The place of a define call (`defineChapter`, `defineProject`): the frame of its caller, as
 * `host` reads it. */
export function definedAt(definition: { readonly call: Error }, host: Host = NODE): StackFrame {
  return host.frames(definition.call)[1] ?? { function: "", file: "", line: 0, col: 0 };
}

/** The location of a syntax error in an imported module: V8 and Node's TypeScript parser start
 * the stack with `file:line` (either a `file:` URL or an absolute path). */
function syntaxLocation(stack: string): { file: string; line: number } | undefined {
  const first = stack.split("\n")[0] ?? "";
  const m = /^((?:file:|\/)\S+?):(\d+)(?::\d+)?$/.exec(first);
  if (m?.[1] === undefined || m[2] === undefined) return undefined;
  return { file: framePath(m[1]), line: Number(m[2]) };
}

/** The value of `key` of `e`, when `e` is an object; undefined otherwise. */
export function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e !== null ? Reflect.get(e, key) : undefined;
}

function stringOf(e: unknown, key: string): string | undefined {
  const v = propertyOf(e, key);
  return typeof v === "string" ? v : undefined;
}

/** An error diagnostic. `code` defaults to `error` when the caller does not give one. */
export function error(message: string, more: { location?: Location; hint?: string; code?: string } = {}): Diagnostic {
  const { code = "error", ...rest } = more;
  return { severity: "error", code, message, ...rest, stack: [], related: [] };
}

function isDiagnostic(v: unknown): v is Diagnostic {
  return typeof v === "object" && v !== null && "message" in v && "severity" in v;
}

/** The engine's own diagnostic of a thrown value: a AulaError's, or the error of a WIT `result`
 * (jco throws it as a ComponentError). */
function engineDiagnostic(thrown: unknown): Diagnostic | undefined {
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
  const all = host.frames(thrown).filter((f) => host.name(f.file) !== undefined);
  const primary = all.findIndex((f) => f.file === chapterFile);
  const own = engineDiagnostic(thrown);
  // An error of a define call with no place of its own is at the caller of that call.
  const defined = thrown instanceof AulaError && thrown.call !== undefined ? host.frames(thrown.call)[1] : undefined;
  const at = primary >= 0 ? all[primary] : own !== undefined ? defined : all[0];
  const kit: Frame[] = (primary >= 0 ? all.slice(0, primary) : all.slice(1)).map((f) => ({
    function: f.function,
    location: { file: named(f.file), line: f.line, col: f.col },
  }));
  let location: Location | undefined =
    at === undefined ? undefined : { file: named(at.file), line: at.line, col: at.col };
  let message = thrown.message;
  let hint = stringOf(thrown, "hint");
  let code = "thrown";
  const related: { label: string; location: Location }[] = [];
  if (own !== undefined) {
    message = own.message;
    hint = own.hint;
    code = own.code ?? "engine-error";
    if (own.location !== undefined) {
      if (location !== undefined && (own.location.line !== location.line || own.location.file !== location.file)) {
        related.push({ label: "called at", location });
      }
      location = own.location;
    }
    related.push(...own.related);
  } else {
    if (thrown.name === "SyntaxError") {
      code = "syntax-error";
      const where = syntaxLocation(stack);
      if (where !== undefined) location = { file: named(where.file), line: where.line, col: 0 };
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
    ...(location === undefined ? {} : { location }),
    stack: kit,
    ...(hint === undefined ? {} : { hint }),
    related,
  };
}

/** The result of a read or a drawing: `ok` is false when there are errors; `value` is there when the chapter
 * ran to its end. */
export interface ChapterResult<T> {
  ok: boolean;
  diagnostics: Diagnostic[];
  value?: T | undefined;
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
function chapterOf(
  project: Pick<ProjectDefinition, "title" | "chapters">,
  index: number,
): ChapterDefinition | Diagnostic {
  return (
    project.chapters[index - 1] ??
    error(`the project has chapters 1 to ${String(project.chapters.length)}; there is no chapter ${String(index)}`)
  );
}

/** How aula reads a chapter. */
export interface ReadOptions {
  /** How aula reads the stack frames and names their files (default: V8 frames, each file
   * named by its path). */
  host?: Host | undefined;
}

/** The folder of a path from the root of the run ("" for the root). */
const folderOf = (name: string): string => {
  const at = name.lastIndexOf("/");
  return at < 0 ? "" : name.slice(0, at);
};

/** The place of the define call of `definition` as diagnostics name it. */
function placeOf(definition: { readonly call: Error }, host: Host): Location {
  const frame = definedAt(definition, host);
  return { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
}

/** Where the files of a run of `project` are found: the project folder (the folder of its
 * `index.ts`), and for chapter `index` (0 is the title card, which runs with the project file)
 * the places that the errors name and the folders of the old rule (before 0.18) for the note of a
 * missing file. */
function assetPlace(
  project: Pick<ProjectDefinition, "call">,
  host: Host,
  index: number,
  chapterFrame: StackFrame,
): AssetPlace {
  const at = placeOf(project, host);
  const folder = folderOf(at.file);
  const chapterFolder = folderOf(host.name(chapterFrame.file) ?? chapterFrame.file);
  return {
    host,
    project: folder,
    related: index === 0 ? [{ label: "title card of", location: at }] : [],
    fallback: chapterFrame,
    legacy: (use: AssetUse) =>
      use === "m.Image" && index > 0
        ? { root: folder, from: chapterFolder }
        : use === "embed" || use === "embed image"
          ? { root: folder, from: folder }
          : undefined,
  };
}

/** The most bytes of one font file. */
const MAX_FONT_BYTES = 10 * 1024 * 1024;

/** The parts of a project that its fonts come from. */
type FontProject = Pick<ProjectDefinition, "fonts" | "theme" | "call">;

/** The font files of `project` in the engine's form, read with the host, and the problem of
 * each file that cannot be read, at the line that gave its path (`font-file`). A file that cannot
 * be read goes to the engine with its problem, so a text in its family names the file. */
function fontFiles(project: FontProject, host: Host): { files: FontFile[]; problems: Diagnostic[] } {
  const place = assetPlace(project, host, -1, definedAt(project, host));
  const problems: Diagnostic[] = [];
  const files = project.fonts.map((font): FontFile => {
    const found = resolveAsset(place, font.path, project.call, "fonts");
    // A project in plain JavaScript can give any value: the engine names it as a string.
    const given: unknown = font.path;
    const written = typeof given === "string" ? given : isAsset(given) ? given.path : String(given);
    const fail = (d: Diagnostic): FontFile["bytes"] => {
      problems.push({
        ...d,
        code: "font-file",
        hint: `give each face of a family one TTF or OTF file: fonts: [{ family, path, weight, style }]. ${d.hint ?? ""}`.trim(),
      });
      return { tag: "err", val: d.message.replace(/^fonts: /, "").replace(`${JSON.stringify(written)} `, "") };
    };
    let bytes: FontFile["bytes"];
    if (isUnresolved(found)) {
      bytes = fail(found);
    } else if (found.size > MAX_FONT_BYTES) {
      bytes = fail(
        found.fail(
          "font-file",
          `fonts: ${JSON.stringify(found.given)} is larger than ${String(MAX_FONT_BYTES / 1024 / 1024)} MB`,
        ),
      );
    } else {
      bytes = { tag: "ok", val: found.read() };
    }
    return {
      family: font.family,
      ...(font.weight === undefined ? {} : { weight: weightNumber("defineProject", font.weight) }),
      italic: font.style === "italic",
      path: isUnresolved(found) ? written : found.path,
      bytes,
    };
  });
  return { files, problems };
}

/** A role in the engine's form: its family, and its weight (`fallback` when none). */
function roleFont(family: string | undefined, weight: Weight | undefined, fallback: number): RoleFont {
  return {
    ...(family === undefined ? {} : { family }),
    weight: weight === undefined ? fallback : weightNumber("theme", weight),
  };
}

/** The family and the weight of each role in the engine's form, from `theme`. */
function roleFonts(theme: Theme): FontDefaults {
  const role = roleFont;
  return {
    body: role(theme.bodyFont, theme.bodyWeight, 400),
    heading: role(theme.headingFont, theme.headingWeight, 700),
    mono: role(theme.monoFont, theme.monoWeight, 400),
  };
}

/** Sets the fonts of `project` in the engine: its font files and the theme's font and weight of
 * each role. Gives the problems of the files and of the roles. */
function setFonts(project: FontProject, host: Host): { engine: string[]; files: Diagnostic[] } {
  const { files, problems } = fontFiles(project, host);
  const said = new Set(
    files.flatMap((f) => (f.bytes.tag === "err" ? [`${JSON.stringify(f.path)} ${f.bytes.val}`] : [])),
  );
  const found = engine.setFonts(files, roleFonts(project.theme ?? defaultTheme));
  return { engine: found.filter((p) => !said.has(p)), files: problems };
}

/** The problem of a file that is not a TrueType or OpenType font, by its first bytes: the check
 * that the engine makes of each font file. Undefined for a font file. */
export function fontFileProblem(bytes: Uint8Array): string | undefined {
  return engine.fontFileProblem(bytes.subarray(0, 4));
}

/** The fonts of a run with no project: the built-in faces, in the default weights. */
const NO_FONTS: FontDefaults = { body: { weight: 400 }, heading: { weight: 700 }, mono: { weight: 400 } };

/** Clears the fonts of the engine at the end of the scope (`using`), also after an error. */
const clearedFonts = (): Disposable => ({ [Symbol.dispose]: () => engine.setFonts([], NO_FONTS) });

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

/** The problems of the project fonts (`defineProject({ fonts })`) and of the theme's
 * `headingFont` and `bodyFont`, at the `defineProject` call: a file that is missing, too large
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
  project: Pick<ProjectDefinition, "chapters" | "lexicon" | "call">,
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
    lexicon: chapter === undefined ? [] : lexiconEntries(project.lexicon),
    asset: (file, used, use) => resolveAsset(place, file, used, use),
  };
}

/** Draws `draw` as a Manim construct. `s.play` and `s.wait` run from t = 0 at 60 frames a
 * second, on a black background. There is no project, no narration and no heading. A path of
 * `m.Image` starts at the folder of the file that has the call, inside its package (the host
 * gives the files: by default, the file system of Node). */
export function renderScene(draw: (s: Scene) => void, options: ReadOptions = {}): SceneRun {
  const host = options.host ?? NODE;
  const place: AssetPlace = { host, project: undefined, related: [], fallback: undefined };
  return drawScene(draw, {
    number: 0,
    count: 1,
    source: "scene",
    file: "scene",
    frames: (e) => host.frames(e),
    lexicon: [],
    asset: (file, used, use) => resolveAsset(place, file, used, use),
  });
}

/** Reads chapter `index` (from 1) of `project`: its text and its text problems, with no move
 * run. The paragraph checks run only when the chapter is checked (`checkChapter`). */
export function readChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "fonts" | "theme" | "call">,
  index: number,
  options: ReadOptions = {},
): ChapterResult<ChapterText> {
  const host = options.host ?? NODE;
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  const run = withFonts(project, host, () => attempt(slot.source, host, () => readRows(chapter, slot)));
  return { ok: run.ok, diagnostics: run.diagnostics, value: run.value?.text };
}

/** Checks chapter `index` (0 is the title card) of `project`, as `aula check` does: it runs
 * the moves in list order with no clock and no narration, and gives the text problems, the
 * engine's checks of the picture after each animation, the kit findings and the paragraph
 * checks. With sync by construction, no check depends on the length of a `say`. */
export function checkChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "fonts" | "theme" | "card" | "call">,
  index: number,
  options: ReadOptions = {},
): ChapterResult<{ diagnostics: Diagnostic[] }> {
  const host = options.host ?? NODE;
  const card = project.card ?? defaultCard;
  const theme = project.theme ?? defaultTheme;
  if (index === 0) {
    const slot = projectSlot(project, 0, host);
    const at = placeOf(project, host);
    return withFonts(project, host, () =>
      attempt(slot.source, host, () => checkTitleCard(project.title, theme, card, slot, at)),
    );
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  return withFonts(project, host, () =>
    attempt(slot.source, host, () => checkRows(chapter, theme, card, slot, (p) => host.exists(p))),
  );
}

/** The problems of the project lexicon (`defineProject({ lexicon })`), at the `defineProject`
 * call: a key that is not one word, a reading that is not `{ say: string }` or
 * `{ phonemes: string }`, an empty `say` reading, and a phoneme that is not in Kokoro's token
 * table. `aula check` gives them once for the project. A chapter leaves out an entry with a
 * problem. */
export function checkLexicon(
  project: Pick<ProjectDefinition, "lexicon" | "call">,
  options: ReadOptions = {},
): Diagnostic[] {
  const host = options.host ?? NODE;
  const frame = definedAt(project, host);
  const location = { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
  const shapes = badReadings(project.lexicon).map((word) =>
    error(`lexicon: the reading of ${JSON.stringify(word)} is not { say: string } or { phonemes: string }`, {
      location,
      hint: 'give the reading as { say: "words" } or { phonemes: "fˈQnimz" }, as for pronounce',
    }),
  );
  return [...shapes, ...engine.checkLexicon(location, lexiconEntries(project.lexicon))];
}

/** The problems of the `pronounce` words of the project title (``defineProject({ id: "video", title: say`…` })``),
 * at the line of its `say`: the problems that a `say` row with the same text gives (the written
 * part is not one word, a phoneme is not in Kokoro's token table, the reading has no
 * phonemes). `aula check` gives them once for the project. A plain string has none. */
export function checkTitle(
  project: Pick<ProjectDefinition, "titleParts" | "titleCall" | "call">,
  options: ReadOptions = {},
): Diagnostic[] {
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
  lint?: boolean | undefined;
  /** Leave out the linear keys of the scene that the sampler interpolates to within a small
   * error (default `true`). Only the test of that rule turns it off. */
  prune?: boolean | undefined;
  /** Record every look and every key, and no description of an animation (default `false`).
   * Only the tests that compare the frames against this recording turn it on. */
  oracle?: boolean | undefined;
}

/** Draws chapter `index` (0 is the title card) of `project` on its narration: its scene, its
 * length in frames, the waits of the narration and the warnings at the moves that the
 * narration waits for. */
export function renderChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "fonts" | "theme" | "card" | "call">,
  index: number,
  options: RenderOptions,
): ChapterResult<ChapterRun> {
  const host = options.host ?? NODE;
  const drawing = {
    narration: options.narration,
    lint: options.lint ?? false,
    prune: options.prune ?? true,
    oracle: options.oracle ?? false,
    count: project.chapters.length + 1,
  };
  const card = project.card ?? defaultCard;
  const theme = project.theme ?? defaultTheme;
  if (index === 0) {
    const slot = projectSlot(project, 0, host);
    const at = placeOf(project, host);
    return withFonts(project, host, () =>
      attempt(slot.source, host, () => drawTitle(project.title, theme, card, slot, at, drawing)),
    );
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = projectSlot(project, index, host);
  return withFonts(project, host, () =>
    attempt(slot.source, host, () => drawRows(chapter, theme, card, slot, drawing)),
  );
}
