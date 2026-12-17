// The errors of the engine's calls. jco throws the `diagnostic` error of a WIT `result` as a
// ComponentError whose message is `[object Object]`. Each call of the engine is wrapped here, in
// one place, so that it throws that diagnostic as an AulaError with its text: a new call of the
// WIT gets it too.
import { AulaError } from "./errors.ts";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";

function isDiagnostic(value: unknown): value is Diagnostic {
  return typeof value === "object" && value != null && "message" in value && "severity" in value;
}

/** True for the class of a resource: jco makes its class and its prototype with no prototype. */
function isResource(value: Function): value is Function & { prototype: object } {
  return Object.getPrototypeOf(value) == null;
}

/** The interfaces of the engine with each call wrapped: the wrapped call throws the diagnostic
 * of a ComponentError (`isComponentError`) as an AulaError, and adds it to `thrown`. A function of
 * an interface is wrapped in a new object; the methods and the static functions of a resource
 * are wrapped in its class, which is this instance's own. Any other throw goes up as it is. */
export function diagnosticErrors(
  isComponentError: (value: unknown) => value is Error & { readonly payload: unknown },
  thrown: WeakSet<AulaError>,
): <T extends object>(exports: T) => T {
  const wrapped = (call: Function) =>
    function (this: unknown, ...args: unknown[]): unknown {
      try {
        return Reflect.apply(call, this, args);
      } catch (error: unknown) {
        if (!isComponentError(error) || !isDiagnostic(error.payload)) throw error;
        const surfaced = new AulaError(error.payload);
        thrown.add(surfaced);
        throw surfaced;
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
