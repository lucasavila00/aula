// The errors of the engine, each with a diagnostic. A failure that goes up to the top is thrown where it happens, with its
// message and fix (`fault`), or is the library's own error; nothing between it and the top-level handler
// of the process touches it. A failure that a caller handles is an `Either` (aula-contract/either).
import type { Diagnostic, Location } from "./generated/interfaces/aula-engine-types.js";
import type { FilePlace } from "./generated/check.ts";

/** `at` as a message has it: `host` names the file. */
export function placeOf(
  { id, line, col }: FilePlace,
  host: { name(file: string): string | undefined | null },
): Location {
  return { file: host.name(id) ?? id, line, col };
}

/** True for a diagnostic of the engine. */
export function isDiagnostic(value: unknown): value is Diagnostic {
  return typeof value === "object" && value != null && "message" in value && "severity" in value;
}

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
  /** A define call (`AulaChapter`): a diagnostic with no place of its own is at the caller of
   * this call. */
  readonly call: Error | undefined | null;
  /** A place that a module loader finds (the line of an import): a diagnostic with no place of its own is there. */
  readonly at: FilePlace | undefined | null;

  constructor(
    diagnostic: Diagnostic,
    call?: Error | null | undefined,
    at?: FilePlace | null | undefined,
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

/** True for an object that is not an array, from JavaScript with no types. */
export const isObject = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v != null && !Array.isArray(v);

/** Throws for a key of `value` that is not one of `fields`: the check of each object of a video that has a closed set of
 * keys. `at` names the object. */
export function checkKeys(at: string, value: object, fields: object): void {
  const names = Object.keys(fields);
  const fix = names.length === 0 ? "give it no field" : `give only the fields ${names.join(", ")}`;
  for (const key of Object.keys(value)) if (!names.includes(key)) fault(`${at} has no field ${key}`, fix);
}
