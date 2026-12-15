// The engine side of a run, for the CLI's runner (in Node) and the web app's in-browser build
// alike: stack frames, the host, and every failure turned into a diagnostic at its chapter line
// (an engine rule, a kit error, a JS error).
//
// The core keeps an Error at each call that needs a place, and the host reads its frames
// (`frames`) when the chapter runs: in Node, from the V8 text of its stack (`v8Frames`, the
// default); in the browser, the app maps the bundle's frames back to the checkout's files. The
// host also says how a frame's file is named in diagnostics (`name`). Frames that `name` drops
// (the engine, the runner) are glue, never a chapter place. It also says if a file exists
// (`exists`), for the paragraph checks.
import { AulaError } from "./errors.ts";
import { isComponentError } from "./load.ts";
import { hasPending, takePending } from "./host.ts";
import type { Diagnostic, Frame, Location } from "./text.ts";
import type { MediaSource } from "./media.ts";
import { ownModule } from "./asset.ts";


export { importUserModule, runUserCode } from "./user-code.ts";
/** The mixer's types of the `music` interface: the sound of a cue, and the timeline of a chapter. */
export type { MixSound, MusicChapter } from "./generated/interfaces/aula-engine-music.js";

/** One frame of a call stack: its function, and its file as the host names it, line and
 * column. */
export interface StackFrame {
  function: string;
  file: string;
  line: number;
  col: number;
}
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
export function chapterNames(project: { readonly chapters: readonly { readonly id: string }[] }): string[] {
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
export const NODE: Host = { frames: v8Frames, name: (file) => file, exists: () => true };

/** The place of a define call (`AulaChapter`, `AulaVideo`): the frame of its caller, as
 * `host` reads it. */
export function definedAt(definition: { readonly call: Error }, host: Host): StackFrame {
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

