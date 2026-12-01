// Running a project's chapters on the engine, for the CLI's runner (in Node) and the web app's
// in-browser build alike: reading one chapter and drawing it, with every failure
// turned into a diagnostic at its chapter line (an engine rule, a kit error, a JS error).
//
// A host says how a stack frame's file is named in diagnostics (`name`): the CLI names
// absolute paths from the workspace root; the browser maps the bundle's frames back to the
// checkout's files first (`stack`). Frames that `name` drops (the engine, the runner) are glue,
// never a chapter place. It also says if a file exists (`exists`), for the paragraph checks.
import type { ChapterDefinition, ChapterRun, ProjectDefinition } from "./engine.ts";
import { drawRows, drawTitle, readRows } from "./engine.ts";
import { AulaError } from "./errors.ts";
import { _util } from "./generated/aula.js";
import { hasPending, takePending } from "./host.ts";
import type { Diagnostic, Frame, Location, ChapterText, Narration, NarrationChapter } from "./text.ts";
import { runUserCode } from "./user-code.ts";

export { importUserModule } from "./user-code.ts";

/** How a host names the files of stack frames. */
export interface Host {
  /** The name of a frame's file in diagnostics (a path from the workspace root), or undefined
   * for a frame that is not a workspace file. */
  name(file: string): string | undefined;
  /** The stack text of a thrown error (default: its `stack`). */
  stack?(error: Error): string;
  /** True when `path`, from the working directory (as the paths in diagnostics are), is a
   * file. The paragraph checks get it (`CheckedChapter.exists`). The CLI reads the file
   * system; the web app has no files, and gives true. */
  exists(path: string): boolean;
}

/** Frames per second of the Lottie files. */
export const FPS = 15;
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

/** One frame of a stack. */
interface StackFrame {
  function: string;
  file: string;
  line: number;
  col: number;
}

/** A frame's file: a `file:` URL as its path. */
function framePath(at: string): string {
  return at.startsWith("file:") ? decodeURIComponent(new URL(at).pathname) : at;
}

/** The frames of a V8 stack. */
function frames(stack: string): StackFrame[] {
  const out: StackFrame[] = [];
  for (const raw of stack.split("\n")) {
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

/** The location of a syntax error in an imported module: V8 starts the stack with `file:line`. */
function syntaxLocation(stack: string): { file: string; line: number } | undefined {
  const first = stack.split("\n")[0] ?? "";
  const m = /^(file:\S+?):(\d+)$/.exec(first);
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

/** An error diagnostic. */
export function error(message: string, more: { location?: Location; hint?: string } = {}): Diagnostic {
  return { severity: "error", message, ...more, stack: [], related: [] };
}

function isDiagnostic(v: unknown): v is Diagnostic {
  return typeof v === "object" && v !== null && "message" in v && "severity" in v;
}

/** The engine's own diagnostic of a thrown value: a AulaError's, or the error of a WIT `result`
 * (jco throws it as a ComponentError). */
function engineDiagnostic(thrown: unknown): Diagnostic | undefined {
  if (thrown instanceof AulaError) return thrown.diagnostic;
  if (_util.isComponentError(thrown) && isDiagnostic(thrown.payload)) return thrown.payload;
  return undefined;
}

/** The diagnostic of a thrown value: the first frame in the chapter file `chapterFile` (as the stack names
 * it) is the location, the workspace frames before it are the stack. When a callback threw inside
 * the engine call, that error is the one reported, with its own stack. */
export function diagnosticOf(value: unknown, chapterFile: string, host: Host): Diagnostic {
  const thrown = hasPending() ? takePending() : value;
  if (!(thrown instanceof Error)) {
    return error(`threw ${typeof thrown === "string" ? thrown : String(thrown)}, not an Error`, {
      hint: "throw an Error: throw new Error(message)",
    });
  }
  const stack = host.stack?.(thrown) ?? thrown.stack ?? "";
  const named = (file: string): string => host.name(file) ?? file;
  const all = frames(stack).filter((f) => host.name(f.file) !== undefined);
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
  const related: { label: string; location: Location }[] = [];
  if (own !== undefined) {
    message = own.message;
    hint = own.hint;
    if (own.location !== undefined) {
      if (location !== undefined && (own.location.line !== location.line || own.location.file !== location.file)) {
        related.push({ label: "called at", location });
      }
      location = own.location;
    }
    related.push(...own.related);
  } else {
    if (thrown.name === "SyntaxError") {
      const where = syntaxLocation(stack);
      if (where !== undefined) location = { file: named(where.file), line: where.line, col: 0 };
      if (/does not provide an export named/.test(message)) {
        hint = TSC;
      } else {
        message = `syntax error: ${message}`;
      }
    } else if (thrown.name === "ReferenceError") {
      hint = TSC;
    } else if (thrown.name === "TypeError") {
      if (/ is not a function/.test(message)) {
        hint = TSC;
      } else if (message.startsWith("Cannot read properties of")) {
        hint =
          "the value before the dot is undefined or null: check that it was made, or returned by the function that made it";
      }
    } else if (thrown.name === "RangeError") {
      if (message.includes("call stack")) hint = "too much recursion or a loop that never ends";
    } else if (message.startsWith("unreachable")) {
      hint = "an engine bug, not a chapter error: report it with the chapter line";
    }
  }
  return {
    severity: "error",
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

/** Runs a chapter; a throw is a diagnostic at the line of the chapter file `file`. */
function attempt<T extends { diagnostics: Diagnostic[] }>(file: string, host: Host, f: () => T): ChapterResult<T> {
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
    error(
      `${slugOf(project.title)} has chapters 1 to ${String(project.chapters.length)}; there is no chapter ${String(index)}`,
    )
  );
}

/** A host that names each file by its path, and takes each path as a file. */
const PATHS: Host = { name: (file) => file, exists: () => true };

/** How aula reads a chapter. */
export interface ReadOptions {
  /** How diagnostics name files (default: by their paths). */
  host?: Host | undefined;
}

/** Reads chapter `index` (from 1) of `project`: its text and its text problems, with no move
 * run. The paragraph checks run only when the chapter is drawn (`renderChapter`). */
export function readChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "theme">,
  index: number,
  options: ReadOptions = {},
): ChapterResult<ChapterText> {
  const host = options.host ?? PATHS;
  const chapter = chapterOf(project, index);
  if (!("place" in chapter)) return { ok: false, diagnostics: [chapter] };
  const file = chapter.place.file;
  const slot = { number: index, count: project.chapters.length, file: host.name(file) ?? file };
  const run = attempt(file, host, () => readRows(chapter, project.theme, slot));
  return { ok: run.ok, diagnostics: run.diagnostics, value: run.value?.text };
}

/** How aula draws a chapter against a narration. */
export interface RenderOptions extends ReadOptions {
  /** The narration. Only this chapter must be narrated; with `partial`, only its first cues. */
  narration: Narration;
  /** Frames per second (default 15, the Lottie rate). */
  fps?: number | undefined;
  /** Run every check and draw no frames. */
  lint?: boolean | undefined;
  /** Accept a narration of the first cues of the chapter only, from its heading to all its
   * paragraphs: the chapter is drawn up to the narrated end, with no overrun check and no
   * paragraph checks. Only the web app sets it, to play a chapter while it is narrated.
   * Without it, a narration with fewer cues than the chapter's text is an error. */
  partial?: boolean | undefined;
}

/** Draws chapter `index` (0 is the title card) of `project`: its Lottie, its length in frames
 * and the lint findings. */
export function renderChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "theme">,
  index: number,
  options: RenderOptions,
): ChapterResult<ChapterRun> {
  const host = options.host ?? PATHS;
  const drawing = {
    narration: options.narration,
    name: chapterNames(project)[index] ?? "",
    fps: options.fps ?? FPS,
    lint: options.lint ?? false,
    partial: options.partial ?? false,
  };
  if (index === 0) return attempt("", host, () => drawTitle(project.theme, drawing));
  const chapter = chapterOf(project, index);
  if (!("place" in chapter)) return { ok: false, diagnostics: [chapter] };
  const file = chapter.place.file;
  const slot = { number: index, count: project.chapters.length, file: host.name(file) ?? file };
  return attempt(file, host, () => drawRows(chapter, project.theme, slot, drawing, (p) => host.exists(p)));
}

/** A chapter with no narration that starts at cue `firstCue`. */
const empty = (firstCue: number): NarrationChapter => ({ firstCue, startFrame: 0, endFrame: 0 });

/** The narration of chapter `index` narrated alone (its cues, or its first cues for a partial
 * render, audio samples counted from its start, and its one entry in `chapters`), placed among
 * `total` chapters for the render pass, so the chapter knows its "n / total": the chapters before
 * it start at cue 0, the ones after it at its last cue. */
export function chapterMeta(narration: Narration, index: number, total: number): Narration {
  const chapter = narration.chapters[0];
  if (chapter === undefined) throw new Error("the narration has no chapter");
  const chapters = Array.from({ length: total }, (_, i) =>
    i < index ? empty(0) : i === index ? chapter : empty(narration.cues.length),
  );
  return { ...narration, chapters };
}
