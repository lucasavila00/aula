// lonim errors. An expected failure is an `Either` value, never a throw: the function that finds
// it makes the final LonimError (message and fix), and each caller returns it unchanged. The
// engine API that chapters call throws its LonimError; lonim turns that throw into an `Either`
// where it runs chapter code (user-code.ts).
import type { Diagnostic } from "./generated/interfaces/lonim-engine-types.js";

/** A failure (`Left`) or a value (`Right`): fp-ts's layout, narrowed by `_tag`. */
export type Either<E, A> = { _tag: "Left"; left: E } | { _tag: "Right"; right: A };

/** A lonim error: `diagnostic` keeps its own place, if any. */
export class LonimError extends Error {
  readonly hint: string | undefined;
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = "LonimError";
    this.hint = diagnostic.hint;
    this.diagnostic = diagnostic;
  }
}

/** A LonimError with `message` and an optional hint: the fix. */
export function lonimError(message: string, hint?: string): LonimError {
  return new LonimError({
    severity: "error",
    message,
    stack: [],
    related: [],
    ...(hint === undefined ? {} : { hint }),
  });
}

/** Throws a LonimError with `message` and an optional hint: the fix. Only the engine API that
 * chapters call throws. */
export function fault(message: string, hint?: string): never {
  throw lonimError(message, hint);
}

/** The JSON value of `text`, the content of `file`; text that is not JSON is a LonimError that
 * names the file, with `fix`. */
export function parseJson(text: string, file: string, fix: string): Either<LonimError, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return { _tag: "Right", right: value };
    // oxlint-disable-next-line lonim/no-catch -- a platform adapter: JSON.parse reports text that is not JSON only by a throw
  } catch (e) {
    return { _tag: "Left", left: lonimError(`${file}: ${e instanceof Error ? e.message : String(e)}`, fix) };
  }
}
