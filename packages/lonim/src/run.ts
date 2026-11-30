// Running a project's chapters on the engine, for the CLI's runner (in Node) and the web app's
// in-browser build alike: the text pass and the render pass of one chapter, with every failure
// turned into a diagnostic at its chapter line (an engine rule, a kit error, a JS error).
//
// A host only says how a stack frame's file is named in diagnostics (`name`): the CLI names
// absolute paths from the workspace root; the browser maps the bundle's frames back to the
// checkout's files first (`stack`). Frames that `name` drops (the engine, the runner) are glue,
// never a chapter place.
import { EngineError } from "./errors.ts";
import type { Diagnostic, Frame, Location, ChapterText, Theme } from "./text.ts";
import { near } from "./text.ts";
import * as Engine from "./index.ts";

/** How a host names the files of stack frames. */
export interface Host {
  /** The name of a frame's file in diagnostics (a path from the workspace root), or undefined
   * for a frame that is not a workspace file. */
  name(file: string): string | undefined;
  /** The stack text of a thrown error (default: its `stack`). */
  stack?(error: Error): string;
}

/** Frames per second of the Lottie files. */
export const FPS = 15;
/** The name of chapter 0, the title card. */
export const TITLE = "00-title";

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
export function chapterNames(project: Pick<Engine.ProjectDefinition, "chapters">): string[] {
  return [TITLE, ...project.chapters.map((c, i) => `${String(i + 1).padStart(2, "0")}-${slugOf(c.heading)}`)];
}

/** Names a "did you mean" may suggest: the names on `m` and the Mobject methods. */
const M_NAMES = Object.keys(Engine.m);
const NAMES = [
  ...Object.keys(Engine),
  ...M_NAMES,
  ...Object.getOwnPropertyNames(Engine.m.Mobject.prototype).filter((n) => n !== "constructor"),
].toSorted();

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

/** An error diagnostic with `code`. */
export function error(code: string, message: string, more: { location?: Location; hint?: string } = {}): Diagnostic {
  return { severity: "error", code, message, ...more, stack: [], related: [] };
}

/** The diagnostic of a thrown value: the first frame in the chapter file `chapterFile` (as the stack names
 * it) is the location, the workspace frames before it are the stack. */
export function diagnosticOf(thrown: unknown, chapterFile: string, host: Host): Diagnostic {
  if (!(thrown instanceof Error)) {
    return error("E-JS-THROW", `threw ${typeof thrown === "string" ? thrown : String(thrown)}, not an Error`, {
      hint: "throw an Error: throw new Error(message)",
    });
  }
  const stack = host.stack?.(thrown) ?? thrown.stack ?? "";
  const named = (file: string): string => host.name(file) ?? file;
  const all = frames(stack).filter((f) => host.name(f.file) !== undefined);
  const primary = all.findIndex((f) => f.file === chapterFile);
  const at = primary >= 0 ? all[primary] : thrown instanceof EngineError ? undefined : all[0];
  const kit: Frame[] = (primary >= 0 ? all.slice(0, primary) : all.slice(1)).map((f) => ({
    function: f.function,
    location: { file: named(f.file), line: f.line, col: f.col },
  }));
  let location: Location | undefined =
    at === undefined ? undefined : { file: named(at.file), line: at.line, col: at.col };
  let message = thrown.message;
  let code = stringOf(thrown, "code");
  let hint = stringOf(thrown, "hint");
  const related: { label: string; location: Location }[] = [];
  if (thrown instanceof EngineError) {
    const own = thrown.diagnostic.location;
    if (own !== undefined) {
      if (location !== undefined && (own.line !== location.line || own.file !== location.file)) {
        related.push({ label: "called at", location });
      }
      location = own;
    }
    related.push(...thrown.diagnostic.related);
  }
  if (code === undefined) {
    if (thrown.name === "SyntaxError") {
      const where = syntaxLocation(stack);
      if (where !== undefined) location = { file: named(where.file), line: where.line, col: 0 };
      const missing = /does not provide an export named '([^']+)'/.exec(message);
      if (missing?.[1] !== undefined) {
        const n = near(missing[1], NAMES);
        code = "E-JS-IMPORT";
        if (n !== undefined) hint = `did you mean ${n}?`;
      } else {
        code = "E-JS-SYNTAX";
        message = `syntax error: ${message}`;
      }
    } else if (thrown.name === "ReferenceError") {
      code = "E-JS-REFERENCE";
      const bare = message.replace(/ is not defined$/, "");
      if (bare !== message) {
        const n = near(bare, M_NAMES);
        hint =
          n === bare
            ? `engine names are on m: m.${n}`
            : n === undefined
              ? "declare it with const before using it, or import it"
              : `did you mean m.${n}? engine names are on m: import { m } from "@beff/lonim"`;
      }
    } else if (thrown.name === "TypeError") {
      code = "E-JS-TYPE";
      const call = /^(.*) is not a function/.exec(message);
      if (call?.[1] !== undefined) {
        const last = call[1].split(".").at(-1) ?? call[1];
        const n = near(last, NAMES);
        const onM = call[1] === `m.${last}` && n !== undefined && M_NAMES.includes(n);
        if (n !== undefined && n !== last) hint = `did you mean ${onM ? "m." : ""}${n}?`;
      } else if (message.startsWith("Cannot read properties of")) {
        hint =
          "the value before the dot is undefined or null: check that it was made, or returned by the function that made it";
      }
    } else if (thrown.name === "RangeError") {
      code = "E-JS-RANGE";
      if (message.includes("call stack")) hint = "too much recursion or a loop that never ends";
    } else if (message.startsWith("unreachable")) {
      code = "E-ENGINE-PANIC";
      hint = "an engine bug, not a chapter error: report it with the chapter line";
    } else {
      code = kit.length > 0 && primary >= 0 ? "E-KIT" : "E-JS-ERROR";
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

/** The result of a pass: `ok` is false when there are errors; `value` is there when the chapter
 * ran to its end. */
export interface PassResult<T> {
  ok: boolean;
  diagnostics: Diagnostic[];
  value?: T | undefined;
}

const isError = (d: Diagnostic): boolean => d.severity === "error";

/** Runs a pass; a throw is a diagnostic at the line of the chapter file `chapter`. */
function attempt(file: string, host: Host, f: () => Engine.ChapterRun): PassResult<Engine.ChapterRun> {
  let run: Engine.ChapterRun;
  try {
    run = f();
  } catch (e) {
    return { ok: false, diagnostics: [diagnosticOf(e, file, host)] };
  }
  return { ok: !run.diagnostics.some(isError), diagnostics: run.diagnostics, value: run };
}

/** The chapter of chapter `index` (from 1) of `project`. */
function chapterOf(
  project: Pick<Engine.ProjectDefinition, "title" | "chapters">,
  index: number,
): Engine.ChapterDefinition | Diagnostic {
  return (
    project.chapters[index - 1] ??
    error(
      "E-PROJECT-CHAPTER",
      `${slugOf(project.title)} has chapters 1 to ${String(project.chapters.length)}; there is no chapter ${String(index)}`,
    )
  );
}

/** The text pass of chapter `index` (from 1): what its chapter writes. */
export function textPass(
  project: Pick<Engine.ProjectDefinition, "title" | "chapters">,
  index: number,
  theme: Theme,
  host: Host,
): PassResult<ChapterText> {
  const chapter = chapterOf(project, index);
  if (!("place" in chapter)) return { ok: false, diagnostics: [chapter] };
  const file = chapter.place.file;
  const pass: Engine.Pass = { kind: "text", theme, chapter: index, count: project.chapters.length + 1 };
  const run = attempt(file, host, () => Engine.runChapter(chapter, pass, host.name(file) ?? file));
  return run.ok
    ? { ok: true, diagnostics: run.diagnostics, value: run.value?.text }
    : { ok: false, diagnostics: run.diagnostics };
}

/** Options of a render pass. */
export interface RenderOptions {
  /** Frames per second (default 15, the Lottie rate). */
  fps?: number | undefined;
  /** Run every check and draw no frames. */
  lint?: boolean | undefined;
  /** `"a-b"`: draw only local cues a to b. */
  cues?: string | undefined;
  /** The chapter's text pass; run here when not given. */
  text?: ChapterText | undefined;
}

/** The render pass of chapter `index` (0 is the title card) against the narration meta JSON:
 * its Lottie, its length in frames and the lint findings. Only that chapter must be narrated. */
export function renderPass(
  project: Pick<Engine.ProjectDefinition, "title" | "chapters">,
  index: number,
  metaJson: string,
  theme: Theme,
  host: Host,
  options: RenderOptions = {},
): PassResult<Engine.ChapterRun> {
  const fps = options.fps ?? FPS;
  const lint = options.lint ?? false;
  const name = chapterNames(project)[index] ?? "";
  if (index === 0) return attempt("", host, () => Engine.runTitle({ metaJson, theme, name, fps, lint }));
  let text = options.text;
  if (text === undefined) {
    const t = textPass(project, index, theme, host);
    if (t.value === undefined) return { ok: false, diagnostics: t.diagnostics };
    text = t.value;
  }
  const chapter = chapterOf(project, index);
  if (!("place" in chapter)) return { ok: false, diagnostics: [chapter] };
  const file = chapter.place.file;
  const pass: Engine.Pass = {
    kind: "render",
    theme,
    metaJson,
    chapter: index,
    name,
    fps,
    lint,
    cues: options.cues,
    text,
  };
  return attempt(file, host, () => Engine.runChapter(chapter, pass, host.name(file) ?? file));
}

/** The narration meta of chapter `index` narrated alone (its cues, audio samples counted from
 * its start, and its one entry in `chapters`), placed among `total` chapters for the render
 * pass, so the chapter knows its "n / total": the chapters before it start at cue 0, the ones
 * after it at its last cue. */
export function chapterMeta<M extends { cues: readonly unknown[]; chapters: readonly object[] }>(
  meta: M,
  index: number,
  total: number,
): M {
  const chapter = meta.chapters[0];
  if (chapter === undefined) throw new Error("narration meta has no chapter");
  const chapters = Array.from({ length: total }, (_, i) =>
    i < index ? { first_cue: 0 } : i === index ? chapter : { first_cue: meta.cues.length },
  );
  return { ...meta, chapters };
}
