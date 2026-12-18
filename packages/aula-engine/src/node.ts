// `aula-engine/node`: the parts of the root capabilities that every Node entry gives the same way.
// - `requireTex`: the sync load of MathJax. `m.MathTex` and `m.Tex` are sync, and Node's `require`
//   loads an ES module with no await. So with `tex: { sync: requireTex }`, the first formula loads
//   MathJax, and a run with no formula does not. `tex-mathjax` is the module next to this one: its
//   source file, or the file of that name that a bundle of this module emits.
// - `packagedFiles`: the `packaged` and `wasm` of `assets`, from the files of aula's packages.
import { createRequire } from "node:module";

import type { Capabilities } from "@beff/diy";

import type { Assets } from "./files.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import { type TexClient, texClientOf } from "./tex.ts";

/** The part of the WebAssembly API that the compile uses: the lib of this package (es2024, Node)
 * has no WebAssembly types. */
declare const WebAssembly: { compile(bytes: Uint8Array): Promise<object> };

/** The `packaged` and `wasm` of `assets` in Node: each file of aula's packages, read with
 * `readFile`, and its compiled module. */
export function packagedFiles(readFile: (url: URL) => Promise<Uint8Array>): Pick<Assets, "packaged" | "wasm"> {
  return {
    packaged: (url) => readFile(new URL(url.href)),
    wasm: async (url) => WebAssembly.compile(await readFile(new URL(url.href))),
  };
}

/** Loads MathJax with `require`, and makes a new client of it. */
export function requireTex(capabilities: Capabilities<RunStorageCapability>): TexClient {
  const require = createRequire(import.meta.url);
  const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the module of aula at this path
  const mathjax = require(`./tex-mathjax.${extension}`) as typeof import("./tex-mathjax.ts");
  return texClientOf(capabilities, mathjax.texClient());
}
