// MathJax in the program.

import type * as MathJax from "aula-engine/mathjax";

/** The bundler puts the module into the file of the program, and its code runs at the call: a formula is sync, so it cannot
 * await an `import()`. */
declare const require: (name: "aula-engine/mathjax") => typeof MathJax;

/** The client of MathJax. */
export const mathjax = (): ReturnType<typeof MathJax.texClient> => require("aula-engine/mathjax").texClient();
