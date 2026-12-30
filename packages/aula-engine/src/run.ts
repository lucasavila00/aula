// The engine side of a run: stack frames, the host, and every failure turned into a diagnostic at its chapter line
// (an engine rule, a kit error, a JS error). The engine reads the stacks and makes the
// diagnostics; this module gives it what the host reads.
//
// The core keeps an Error at each call that needs a place, and the host reads its frames
// (`frames`) when the chapter runs: from the text of its stack (`stackFrames`), each at its place in
// the file of the author. The host also says how a frame's file is named in diagnostics (`name`). Frames that `name` drops
// (the engine, the runner) are glue, never a chapter place. It also says if a file exists
// (`exists`), for the paragraph checks.
import type { Capabilities } from "@beff/diy";

import { AulaError, isDiagnostic } from "./errors.ts";
import type { Either } from "aula-contract/either";
import { getEngine } from "./load.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import { runUserCode } from "./user-code.ts";
import { CallbackError } from "./engine-errors.ts";
import type { Diagnostic, Frame, Location } from "./generated/interfaces/aula-engine-types.js";
import type { ClipFile, Thrown } from "./generated/interfaces/aula-engine-engine.js";
import { ownModule } from "./asset.ts";
import * as engineConstants from "./generated/constants.ts";

/** One frame of a call stack: its function, and its file as the host names it, line and
 * column. */
export interface StackFrame {
  function: string;
  file: string;
  line: number;
  col: number;
}

/** How a host reads stack frames and names their files. */
export interface Host {
  /** The frames of an error: of a call that the core keeps, or of a thrown error. The first
   * frame is the function that made the error. */
  frames(error: Error): StackFrame[];
  /** The name of a frame's file in diagnostics (a path from the project root), or undefined
   * for a frame that is not a project file. */
  name(file: string): string | undefined | null;
  /** True when `path`, from the project (the folder of `aula.json` in the CLI), is a
   * file. The rules of the theme get it (`ChapterFacts.exists`). The CLI reads the file
   * system; the web app has no files, and gives true. */
  exists(path: string): boolean;
  /** The picture, the clip or the font `file`, as the module loader names it (`Asset.file`), or undefined when there is
   * none (`resolveAsset`). A host with no files gives none. */
  media?: ((file: string) => MediaSource | undefined | null) | null | undefined;
  /** What the clips of `embed` are. A host with no clips gives none. */
  clips?: ClipSource | null | undefined;
  /** The line and the column of the default export of the module `file`, or null when it has none. A host with no files gives
   * none. */
  defaultExport?: ((file: string) => readonly [line: number, col: number] | null | undefined) | null | undefined;
}

/** What the files of an `embed` are. The host reads them: no code gets the bytes of a clip. An error has no place. */
export interface ClipSource {
  /** The kind and the length of the clip `file`. `withImage` says if the `embed` has an `image`. */
  clip(file: string, withImage: boolean): Either<Diagnostic, ClipFile>;
  /** The check of `file`, the picture of a sound. */
  clipImage(file: string): Either<Diagnostic, null>;
}

/** A picture, a clip or a font of the project: its size, and the bytes of a picture or a font. */
export interface MediaSource {
  readonly size: number;
  read(): Uint8Array;
}

// The frames of this module are never the line of a use of a file.
ownModule(new Error("run.ts"));

/** Frames per second of the scenes and of a chapter run, from the engine's `constants`. */
export const { FPS } = engineConstants;

/** The name of chapter 0, the title card. */
const TITLE = "title";

/** The chapter names of a project in narration order: the title card, then the id of each
 * chapter. */
export function chapterNames(project: { readonly chapters: readonly { readonly id: string }[] }): string[] {
  return [TITLE, ...project.chapters.map((c) => c.id)];
}

/** The frames of an error from the text of its stack (V8, SpiderMonkey or JavaScriptCore), read
 * by the engine (`stack-frames`), with `file:` URLs as paths. */
export function stackFrames(capabilities: Capabilities<RunStorageCapability>, made: Error): StackFrame[] {
  return getEngine(capabilities)
    .report.stackFrames(made.stack ?? "")
    .map((f) => ({ function: f.function, ...place(f.location) }));
}

/** A location as the fields of a frame. */
const place = (at: Location): Omit<StackFrame, "function"> => ({ file: at.file, line: at.line, col: at.col });

/** The host with no files: the frames of the stack text, each file named by its path, and each path taken as a file. */
export const stackHost = (capabilities: Capabilities<RunStorageCapability>): Host => ({
  frames: (made) => stackFrames(capabilities, made),
  name: (file) => file,
  exists: () => true,
});

/** The place of a define call (`AulaChapter`): the frame of its caller, as
 * `host` reads it. */
export function definedAt(definition: { readonly call: Error }, host: Host): StackFrame {
  return host.frames(definition.call)[1] ?? { function: "", file: "", line: 0, col: 0 };
}

/** The value of `key` of `e`, when `e` is an object; undefined otherwise. */
export function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e != null ? Reflect.get(e, key) : undefined;
}

function stringOf(e: unknown, key: string): string | undefined | null {
  const v = propertyOf(e, key);
  return typeof v === "string" ? v : undefined;
}

/** An error diagnostic with its stable `code`: the text shows it as `error[<code>]:`. */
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

/** The engine's own diagnostic of a thrown value: a AulaError's (the engine throws the error of
 * a WIT `result` as one), or the `diagnostic` of the error that a bundled module throws in place
 * of a module that does not build (`bundle` of aula-project). */
function engineDiagnostic(thrown: unknown): Diagnostic | undefined | null {
  if (thrown instanceof AulaError) return thrown.diagnostic;
  const carried: unknown = thrown instanceof Error ? Reflect.get(thrown, "diagnostic") : undefined;
  return isDiagnostic(carried) ? carried : undefined;
}

/** Runs an engine call: its value, or the diagnostic of the error of its WIT `result` (which the
 * engine throws as an AulaError). Any other throw goes up. */
export function engineCall<T>(capabilities: Capabilities<RunStorageCapability>, run: () => T): Either<Diagnostic, T> {
  const ran = runUserCode(run);
  if (ran._tag === "Right") return ran;
  if (getEngine(capabilities).isEngineError(ran.left)) return { _tag: "Left", left: ran.left.diagnostic };
  throw ran.left;
}

/** `value` and its causes, in order: a cause that is in the chain already ends it. A `CallbackError` and what the
 * callback threw are one value of the chain. */
function causeChain(value: unknown): unknown[] {
  const chain: unknown[] = [value];
  let last: unknown = value;
  while (last instanceof Error && last.cause != null && !chain.includes(last.cause)) {
    last = last.cause;
    chain.push(last);
  }
  return chain.filter((_link, i) => !(chain[i - 1] instanceof CallbackError));
}

/** One value of a thrown chain as the engine takes it: its frames as `host` reads and names
 * them (the frames of files that `host` does not name are left out). A `CallbackError` is what the callback threw,
 * with the frames of the call after its own. */
function thrownOf(capabilities: Capabilities<RunStorageCapability>, value: unknown, host: Host): Thrown {
  const named = (at: { file: string; line: number; col: number }): Location => ({
    file: host.name(at.file) ?? at.file,
    line: at.line,
    col: at.col,
  });
  const framesOf = (at: Error): Frame[] =>
    host
      .frames(at)
      .filter((f) => host.name(f.file) != null)
      .map((f) => ({ function: f.function, location: named(f) }));
  if (value instanceof CallbackError) {
    const inner = thrownOf(capabilities, value.cause, host);
    const seen = new Set(inner.frames.map((f) => JSON.stringify(f.location)));
    return {
      ...inner,
      frames: [...inner.frames, ...framesOf(value).filter((f) => !seen.has(JSON.stringify(f.location)))],
    };
  }
  if (!(value instanceof Error)) {
    return { error: false, name: "", message: typeof value === "string" ? value : String(value), frames: [] };
  }
  // A function that calls itself, with no call of the engine, can fill the call stack: the place is that function.
  // In any other full call stack the place is the call of the engine: the same one wherever the stack became full.
  const { error: stopped, fullStack } = getEngine(capabilities).stop;
  const inFunction =
    value === stopped && fullStack != null && host.frames(fullStack).every((f) => host.name(f.file) != null);
  const frames = framesOf(inFunction ? fullStack : value);
  const own = engineDiagnostic(value);
  // An error of a define call with no place of its own is at the caller of that call. An error
  // that a module loader found is at its place (`AulaError.at`).
  const defined = value instanceof AulaError ? (value.call != null ? host.frames(value.call)[1] : value.at) : undefined;
  const hint = stringOf(value, "hint");
  return {
    error: true,
    name: value.name,
    message: value.message,
    frames,
    ...(hint == null ? {} : { hint }),
    ...(own == null ? {} : { diagnostic: own }),
    ...(defined == null ? {} : { defined: named(defined) }),
  };
}

/** The diagnostic of a thrown value and its causes (`thrown-diagnostic` of the engine): the first
 * frame in the chapter file `chapterFile` (as the stack names it) is the location, the project
 * frames before it are the stack. */
export function diagnosticOf(
  capabilities: Capabilities<RunStorageCapability>,
  value: unknown,
  chapterFile: string,
  host: Host,
): Diagnostic {
  const chain = causeChain(value).map((link) => thrownOf(capabilities, link, host));
  return getEngine(capabilities).report.thrownDiagnostic(chain, host.name(chapterFile) ?? chapterFile);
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
