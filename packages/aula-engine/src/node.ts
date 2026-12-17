// `aula-engine/node`: the sync load of MathJax in Node. `m.MathTex` and `m.Tex` are sync, and
// Node's `require` loads an ES module with no await. So with `tex: lazies.sync(requireTex)`, the
// first formula loads MathJax, and a run with no formula does not. `tex-mathjax` is the module
// next to this one: its source file, or the file of that name that a bundle of this module emits.
import { createRequire } from "node:module";

import { type TexClient, texClientOf } from "./tex.ts";

/** Loads MathJax with `require`, and makes a new client of it. */
export function requireTex(): TexClient {
  const require = createRequire(import.meta.url);
  const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the module of aula at this path
  const mathjax = require(`./tex-mathjax.${extension}`) as typeof import("./tex-mathjax.ts");
  return texClientOf(mathjax.texClient());
}
