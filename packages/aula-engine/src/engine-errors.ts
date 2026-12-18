// The errors of the engine's calls. jco throws the `diagnostic` error of a WIT `result` as that
// plain object. Each call of the engine is wrapped here, in
// one place, so that it throws that diagnostic as an AulaError with its text: a new call of the
// WIT gets it too.
import { Problems } from "./diagnostics.ts";
import { AulaError } from "./errors.ts";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";

function isDiagnostic(value: unknown): value is Diagnostic {
  return typeof value === "object" && value != null && "message" in value && "severity" in value;
}

/** True for a WIT `result` error that is a list of diagnostics. */
function isDiagnosticList(value: unknown): value is Diagnostic[] {
  return Array.isArray(value) && value.every((item) => isDiagnostic(item));
}

/** True for the class of a resource: jco makes its class and its prototype with no prototype. */
function isResource(value: Function): value is Function & { prototype: object } {
  return Object.getPrototypeOf(value) == null;
}

/** The interfaces of the engine with each call wrapped: the wrapped call throws a thrown
 * diagnostic as an AulaError, and adds it to `thrown`; a thrown list of diagnostics goes up as
 * Problems. A function of an interface is wrapped in a new object; the methods and the static
 * functions of a resource are wrapped in its class, which is this instance's own. Any other
 * throw goes up as it is. */
export function diagnosticErrors(thrown: WeakSet<AulaError>): <T extends object>(exports: T) => T {
  const wrapped = (call: Function) =>
    function (this: unknown, ...args: unknown[]): unknown {
      try {
        return Reflect.apply(call, this, args);
      } catch (error: unknown) {
        if (isDiagnostic(error)) {
          const surfaced = new AulaError(error);
          thrown.add(surfaced);
          throw surfaced;
        }
        if (isDiagnosticList(error)) throw new Problems(error);
        throw error;
      }
    };
  const wrapOwn = (target: object): void => {
    for (const key of Object.getOwnPropertyNames(target)) {
      const value: unknown = Reflect.get(target, key);
      if (key !== "constructor" && typeof value === "function" && !isResource(value)) {
        Reflect.set(target, key, wrapped(value));
      }
    }
  };
  return <T extends object>(exports: T): T => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(exports)) {
      if (typeof value !== "function") out[key] = value;
      else if (isResource(value)) {
        wrapOwn(value.prototype);
        wrapOwn(value);
        out[key] = value;
      } else out[key] = wrapped(value);
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same keys, each call wrapped with its own signature
    return out as T;
  };
}
