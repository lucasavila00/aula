// The renderer component (crates/aula-render), made one time for a run from the compiled modules of
// `assets.wasm`, as the engine is (`getEngineMemoized`), and the errors of its calls. jco throws the
// `string` error of a WIT `result` as that string. Each call of the component is wrapped here, in one
// place where the binding loads, so that it throws an Error with the renderer's text: a new call of
// the WIT gets it too.
import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, fault, once, type RunStorageCapability } from "aula-engine";

import { instantiate, type Root } from "./generated/aula-render.js";

/** The file `name` of the renderer: next to its JS in a checkout, and next to this module in the npm
 * package. */
const file = (name: string): URL =>
  new URL(import.meta.url.endsWith(".ts") ? `generated/${name}` : name, import.meta.url);

/** The WebAssembly module of the renderer. */
export const RENDERER = file("aula-render.core.wasm");

/** The core modules of the component, by the names that jco gives them. */
const CORE: Readonly<Record<string, URL>> = {
  "aula-render.core.wasm": RENDERER,
  "aula-render.core2.wasm": file("aula-render.core2.wasm"),
  "aula-render.core3.wasm": file("aula-render.core3.wasm"),
};

/** True for the class of a resource: jco makes its class and its prototype with no prototype. */
function isResource(value: Function): value is Function & { prototype: object } {
  return Object.getPrototypeOf(value) == null;
}

/** Wraps one call so it throws a string error as an Error with that text as the message. Any
 * other throw goes up as it is. */
const wrapped = (call: Function) =>
  function (this: unknown, ...args: unknown[]): unknown {
    try {
      return Reflect.apply(call, this, args);
    } catch (error: unknown) {
      if (typeof error !== "string") throw error;
      throw new Error(error, { cause: error });
    }
  };

/** Wraps each method and static function of a resource class. */
const wrapOwn = (target: object): void => {
  for (const key of Object.getOwnPropertyNames(target)) {
    const value: unknown = Reflect.get(target, key);
    if (key !== "constructor" && typeof value === "function" && !isResource(value)) {
      Reflect.set(target, key, wrapped(value));
    }
  }
};

/** The renderer's calls, each wrapped: a function of the interface is wrapped in a new object;
 * the methods and the static functions of a resource are wrapped in its class, which is this
 * instance's own. */
function componentErrors<T extends object>(exports: T): T {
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

/** The renderer of the run: its calls throw the renderer's error text with the component error as
 * their cause. */
export function getRendererMemoized(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
): Promise<Root["render"]> {
  const module = (name: string) =>
    capabilities.assets.wasm(CORE[name] ?? fault(`the renderer has no core module ${name}`, "report it"));
  return once(capabilities, "renderer", async () => {
    // With a promise for each module, jco gives a promise of the component: its type does not say so.
    const root = await Promise.resolve(instantiate(module, {}));
    return componentErrors(root.render);
  });
}
