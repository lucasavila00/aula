// The errors of the renderer's calls. jco throws the `string` error of a WIT `result` as a
// ComponentError whose payload is that text. Each call of the component is wrapped here, in one
// place where the binding loads, so that it throws an Error with the renderer's text and the
// ComponentError as its cause: a new call of the WIT gets it too.
import { render as binding } from "./generated/aula-render.js";

function isPayloadError(value: unknown): value is Error & { readonly payload: string } {
  return value instanceof Error && "payload" in value && typeof value.payload === "string";
}

/** True for the class of a resource: jco makes its class and its prototype with no prototype. */
function isResource(value: Function): value is Function & { prototype: object } {
  return Object.getPrototypeOf(value) == null;
}

/** The renderer's calls, each wrapped: the wrapped call throws a ComponentError (`isPayloadError`)
 * as an Error with its payload as the message and the component error as its cause. A function of
 * the interface is wrapped in a new object; the methods and the static functions of a resource are
 * wrapped in its class, which is this instance's own. Any other throw goes up as it is. */
function componentErrors<T extends object>(exports: T): T {
  const wrapped = (call: Function) =>
    function (this: unknown, ...args: unknown[]): unknown {
      try {
        return Reflect.apply(call, this, args);
      } catch (error: unknown) {
        if (!isPayloadError(error)) throw error;
        throw new Error(error.payload, { cause: error });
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
}

/** The renderer component: its calls throw the renderer's error text with the component error as
 * their cause. */
export const render = componentErrors(binding);
