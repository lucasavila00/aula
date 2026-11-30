// aula errors. An expected failure is an `Either` value, never a throw: the function that finds
// it makes the final AulaError (message and fix), and each caller returns it unchanged. The
// engine API that chapters call throws its AulaError; aula turns that throw into an `Either`
// where it runs chapter code (user-code.ts).
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";

/** A failure (`Left`) or a value (`Right`): fp-ts's layout, narrowed by `_tag`. */
export type Either<E, A> = { _tag: "Left"; left: E } | { _tag: "Right"; right: A };

/** A aula error: `diagnostic` keeps its own place, if any. */
export class AulaError extends Error {
  readonly hint: string | undefined;
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = "AulaError";
    this.hint = diagnostic.hint;
    this.diagnostic = diagnostic;
  }
}

/** A AulaError with `message` and an optional hint: the fix. */
export function aulaError(message: string, hint?: string): AulaError {
  return new AulaError({
    severity: "error",
    message,
    stack: [],
    related: [],
    ...(hint === undefined ? {} : { hint }),
  });
}

/** Throws a AulaError with `message` and an optional hint: the fix. Only the engine API that
 * chapters call throws. */
export function fault(message: string, hint?: string): never {
  throw aulaError(message, hint);
}

/** The JSON value of `text`, the content of `file`; text that is not JSON is a AulaError that
 * names the file, with `fix`. */
export function parseJson(text: string, file: string, fix: string): Either<AulaError, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return { _tag: "Right", right: value };
    // oxlint-disable-next-line aula/no-catch -- a platform adapter: JSON.parse reports text that is not JSON only by a throw
  } catch (e) {
    return { _tag: "Left", left: aulaError(`${file}: ${e instanceof Error ? e.message : String(e)}`, fix) };
  }
}
