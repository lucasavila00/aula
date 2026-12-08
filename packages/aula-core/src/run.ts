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
  closeRun,
  drawRows,
  drawTitle,
  readRows,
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
import { type MediaInfo, type MediaSource, probeMedia, projectPath } from "./media.ts";
import type { FontDefaults, FontFile, RoleFont } from "./generated/interfaces/aula-engine-engine.js";
import { type PlacedPicture, probePicture } from "./picture.ts";

export { importUserModule } from "./user-code.ts";
export { renderScene } from "./engine.ts";
export type { Leaf, SceneRun } from "./engine.ts";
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
  /** The file at `path` (from the working directory, as `exists`), or undefined when there is
   * none: what an `embed` reads in its header (`probeMedia`). A host with no files gives none. */
  media?(path: string): MediaSource | undefined;
}

/** Frames per second of the scenes: the engine's rate (`engine.fps()`, which
 * `constants.test.ts` checks), as a value here: an import does not load the engine. */
export const FPS = 60;

/** `tts`: the narrator engine (tokens to audio), and `music`: the music bed, after
 * `loadEngine()`. */
export { engineMemoryBytes, initG2p, loadEngine, music, tts } from "./load.ts";
/** MathJax for `m.MathTex`/`m.Tex`: await before the sync chapter code that may construct them. */
export { loadTex } from "./tex.ts";
/** The name of chapter 0, the title card. */
export const TITLE = "title";

/** The slug of a title or heading: lower-case words joined by `-`. */
export function slugOf(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** The chapter names of a project in narration order: the title card, then `NN-<heading slug>`. */
export function chapterNames(project: Pick<ProjectDefinition, "chapters">): string[] {
  return [TITLE, ...project.chapters.map((c, i) => `${String(i + 1).padStart(2, "0")}-${slugOf(c.heading)}`)];
}

/** The hint of a wrong name: `tsc` names the name and its line. */
const TSC = "run tsc: it finds wrong names before aula runs";

/** A frame's file: a `file:` URL as its path. */
function framePath(at: string): string {
  return at.startsWith("file:") ? decodeURIComponent(new URL(at).pathname) : at;
}

/** The frames of an error from the V8 text of its stack (Node), with `file:` URLs as paths. */
export function v8Frames(made: Error): StackFrame[] {
  const out: StackFrame[] = [];
  for (const raw of (made.stack ?? "").split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("at ")) continue;
    const body = line.slice(3);
    const paren = /^(.*) \((.*)\)$/.exec(body);
    const fn = paren?.[1] ?? "";
    const at = paren?.[2] ?? body;
    const m = /^(.*):(\d+):(\d+)$/.exec(at);
    if (m?.[1] === undefined || m[2] === undefined || m[3] === undefined) continue;
    out.push({
      function: fn.replace(/^(async |new )/, ""),
      file: framePath(m[1]),
      line: Number(m[2]),
      col: Number(m[3]),
    });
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

function propertyOf(e: unknown, key: string): unknown {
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
  const at = primary >= 0 ? all[primary] : own !== undefined ? undefined : all[0];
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

const isError = (d: Diagnostic): boolean => d.severity === "error";

/** Runs one pass of a chapter (`renderChapter`, `readChapter`, `checkChapter`); a throw is a
 * diagnostic at the line of the chapter file `file`. At its end, also after an error, the
 * engine frees the chapter and the objects of the pass (`closeRun`). */
function attempt<T extends { diagnostics: Diagnostic[] }>(file: string, host: Host, f: () => T): ChapterResult<T> {
  try {
    const run = runUserCode(f);
    if (run._tag === "Left") return { ok: false, diagnostics: [diagnosticOf(run.left, file, host)] };
    return { ok: !run.right.diagnostics.some(isError), diagnostics: run.right.diagnostics, value: run.right };
  } finally {
    closeRun();
  }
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

/** The folder of the project, as the host names it (`.` for the working directory): where the
 * path of an `embed` starts. */
function projectFolder(project: Pick<ProjectDefinition, "call">, host: Host): string {
  const file = definedAt(project, host).file;
  const name = host.name(file) ?? file;
  const slash = name.lastIndexOf("/");
  return slash === -1 ? "." : name.slice(0, slash);
}

/** The file `given` of an `embed` (a path from the project folder): what it is, or why it
 * cannot play. */
function clipOf(host: Host, folder: string, given: string): MediaInfo | string {
  const found = projectPath(given);
  if ("problem" in found) return `embed: ${JSON.stringify(given)} ${found.problem}`;
  const source = host.media?.(folder === "." ? found.path : `${folder}/${found.path}`);
  if (source === undefined) return `embed: no file ${JSON.stringify(given)} in the project folder`;
  const probed = probeMedia(source);
  return typeof probed === "string" ? `embed: ${JSON.stringify(given)} ${probed}` : probed;
}

/** The folder of the chapter file `file`, from the project folder ("" for the project folder). */
function chapterFolder(project: Pick<ProjectDefinition, "call">, file: string, host: Host): string {
  const folder = projectFolder(project, host);
  const name = host.name(file) ?? file;
  const slash = name.lastIndexOf("/");
  const dir = slash === -1 ? "." : name.slice(0, slash);
  if (dir === folder) return "";
  return dir.startsWith(`${folder}/`) ? dir.slice(folder.length + 1) : "";
}

/** The file `given` of an `m.Image` (a path from the chapter file, in the folder `from` of the
 * project): its picture, or why it cannot be drawn. */
function pictureOf(host: Host, folder: string, from: string, given: string): PlacedPicture | string {
  const found = projectPath(given, from);
  if ("problem" in found) return `m.Image: ${JSON.stringify(given)} ${found.problem}`;
  const source = host.media?.(folder === "." ? found.path : `${folder}/${found.path}`);
  if (source === undefined) {
    return `m.Image: no file ${JSON.stringify(given)} in the project folder (the path starts at the chapter file)`;
  }
  const probed = probePicture(source);
  return typeof probed === "string" ? `m.Image: ${JSON.stringify(given)} ${probed}` : { ...probed, path: found.path };
}

/** The most bytes of one font file. */
const MAX_FONT_BYTES = 10 * 1024 * 1024;

/** The parts of a project that its fonts come from. */
type FontProject = Pick<ProjectDefinition, "fonts" | "theme" | "call">;

/** The font files of `project` in the engine's form, read with the host. A file that the host
 * cannot read goes to the engine with its problem, so a text in its family names the file. */
function fontFiles(project: FontProject, host: Host): FontFile[] {
  const folder = projectFolder(project, host);
  return project.fonts.map((font) => {
    const read = (): FontFile["bytes"] => {
      const found = projectPath(font.path);
      if ("problem" in found) return { tag: "err", val: found.problem };
      const source = host.media?.(folder === "." ? found.path : `${folder}/${found.path}`);
      if (source === undefined) return { tag: "err", val: "is not a file of the project folder" };
      if (source.size > MAX_FONT_BYTES) {
        return { tag: "err", val: `is larger than ${String(MAX_FONT_BYTES / 1024 / 1024)} MB` };
      }
      return { tag: "ok", val: source.read() };
    };
    return {
      family: font.family,
      ...(font.weight === undefined ? {} : { weight: weightNumber("defineProject", font.weight) }),
      italic: font.style === "italic",
      path: font.path,
      bytes: read(),
    };
  });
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
function setFonts(project: FontProject, host: Host): string[] {
  return engine.setFonts(fontFiles(project, host), roleFonts(project.theme ?? defaultTheme));
}

/** The problem of a file that is not a TrueType or OpenType font, by its first bytes: the check
 * that the engine makes of each font file. Undefined for a font file. */
export function fontFileProblem(bytes: Uint8Array): string | undefined {
  return engine.fontFileProblem(bytes.subarray(0, 4));
}

/** The fonts of a run with no project: the built-in faces, in the default weights. */
const NO_FONTS: FontDefaults = { body: { weight: 400 }, heading: { weight: 700 }, mono: { weight: 400 } };

/** Runs `f` with the fonts of `project` set in the engine, and clears them after it: a run
 * depends only on its own project. A text made outside the run (at the top of a module) has the
 * fonts of no project; the chapter refuses it when the project has fonts. */
function withFonts<T>(project: FontProject, host: Host, f: () => T): T {
  setFonts(project, host);
  try {
    return f();
  } finally {
    engine.setFonts([], NO_FONTS);
  }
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
  const frame = definedAt(project, host);
  const location = { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
  let problems: string[];
  try {
    problems = setFonts(project, host);
  } finally {
    engine.setFonts([], NO_FONTS);
  }
  return problems.map((problem) =>
    error(`fonts: ${problem}`, {
      location,
      hint: "give each face of a family one TTF or OTF file of the project folder: fonts: [{ family, path, weight, style }]",
      code: "font-file",
    }),
  );
}

/** The slot of chapter `index` (from 1) of `project`. */
function slotOf(
  project: Pick<ProjectDefinition, "chapters" | "lexicon" | "call">,
  chapter: ChapterDefinition,
  index: number,
  host: Host,
): ChapterSlot {
  const source = definedAt(chapter, host).file;
  return {
    number: index,
    count: project.chapters.length,
    source,
    file: host.name(source) ?? source,
    frames: (e) => host.frames(e),
    lexicon: lexiconEntries(project.lexicon),
    clip: (given) => clipOf(host, projectFolder(project, host), given),
    picture: (given) => pictureOf(host, projectFolder(project, host), chapterFolder(project, source, host), given),
  };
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
  const slot = slotOf(project, chapter, index, host);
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
    return withFonts(project, host, () =>
      attempt("", host, () => checkTitleCard(project.title, theme, card, project.chapters.length)),
    );
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = slotOf(project, chapter, index, host);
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

/** The problems of the `pronounce` words of the project title (``defineProject({ title: say`…` })``),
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
    return withFonts(project, host, () => attempt("", host, () => drawTitle(project.title, theme, card, drawing)));
  }
  const chapter = chapterOf(project, index);
  if (!("call" in chapter)) return { ok: false, diagnostics: [chapter] };
  const slot = slotOf(project, chapter, index, host);
  return withFonts(project, host, () =>
    attempt(slot.source, host, () => drawRows(chapter, theme, card, slot, drawing)),
  );
}
