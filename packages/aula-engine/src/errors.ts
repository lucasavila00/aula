// aula errors. A failure that goes up to the top is thrown where it happens, with its message
// and fix (`fault`), or is the library's own error; nothing between it and the top-level handler
// of the process touches it. A failure that a caller handles is an `Either` that the function
// that finds it returns, and the caller branches on it.
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";

/** A failure (`Left`) or a value (`Right`): fp-ts's layout, narrowed by `_tag`. */
export type Either<E, A> = { _tag: "Left"; left: E } | { _tag: "Right"; right: A };

/** The error of an operation that could not run: its diagnostics. */
export class Problems extends Error {
  readonly diagnostics: Diagnostic[];

  constructor(diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => d.message).join("\n"));
    this.diagnostics = diagnostics;
  }
}

/** A aula error: `diagnostic` keeps its own place, if any. */
export class AulaError extends Error {
  readonly hint: string | undefined | null;
  readonly diagnostic: Diagnostic;
  /** A define call (`AulaVideo`): a diagnostic with no place of its own is at the caller of
   * this call. */
  readonly call: Error | undefined | null;
  /** A place that a module loader finds (the line of an import), with its file as the stack
   * frames name it: a diagnostic with no place of its own is there, and the host names the file. */
  readonly at: { readonly file: string; readonly line: number; readonly col: number } | undefined | null;

  constructor(
    diagnostic: Diagnostic,
    call?: Error | null | undefined,
    at?: { readonly file: string; readonly line: number; readonly col: number } | null | undefined,
    cause?: Error | null | undefined,
  ) {
    super(diagnostic.message, cause == null ? undefined : { cause });
    this.name = "AulaError";
    this.hint = diagnostic.hint;
    this.diagnostic = diagnostic;
    this.call = call;
    this.at = at;
  }
}

/** A AulaError with `message` and an optional hint: the fix. The diagnostic's `code` is
 * `api-error` (stable for `aula check --json`). */
export function aulaError(
  message: string,
  hint?: string | null | undefined,
  cause?: Error | null | undefined,
): AulaError {
  return new AulaError(
    {
      severity: "error",
      code: "api-error",
      message,
      stack: [],
      related: [],
      ...(hint == null ? {} : { hint }),
    },
    undefined,
    undefined,
    cause,
  );
}

/** Throws a AulaError with `message` and an optional hint: the fix. */
export function fault(message: string, hint?: string | null | undefined, cause?: Error | null | undefined): never {
  throw aulaError(message, hint, cause);
}

/** Runs `run`, the step `name`. Its error goes up as `<name> failed: <message>`, with the error as
 * its `cause`: the error screen says which step failed, and why. */
export async function inStep<T>(name: string, run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error: unknown) {
    throw new Error(`${name} failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/** `text` as JSON, or `Left` with the `SyntaxError` of bad JSON: `JSON.parse` reports bad JSON
 * only by a throw, and this is its one adapter. Any other error goes up. */
export function parseJson(text: string): Either<SyntaxError, unknown> {
  try {
    return { _tag: "Right", right: JSON.parse(text) };
  } catch (error: unknown) {
    if (error instanceof SyntaxError) return { _tag: "Left", left: error };
    throw error;
  }
}

/** `running` as an Either, at once: `Left` with its error. For work that starts before the caller
 * knows if it needs the result (the clock of the cues during the order pass): the failure
 * has a handler from the start, so a result that the caller drops is never an unhandled
 * rejection. A caller that reads the result throws the `Left` again. */
export function settled<T>(running: Promise<T>): Promise<Either<unknown, T>> {
  return running.then(
    (right): Either<unknown, T> => ({ _tag: "Right", right }),
    (left: unknown): Either<unknown, T> => ({ _tag: "Left", left }),
  );
}
