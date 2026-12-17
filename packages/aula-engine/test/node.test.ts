import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

/** Runs `body` in a new Node process, after the load of the engine, and gives the JSON that it
 * prints. `mathjax()` is true when the process has loaded the module of MathJax. A worker of
 * Vitest keeps its modules from file to file, so only a new process shows the first formula. */
function inNode(body: string): unknown {
  const script = `
    import { createRequire } from "node:module";
    import { readFile } from "node:fs/promises";
    import { engineClient, texGlyphs } from ${JSON.stringify(`${SRC}/index.ts`)};
    import { compileEngine } from ${JSON.stringify(`${SRC}/capability.ts`)};
    import { lazyTex } from ${JSON.stringify(`${SRC}/node.ts`)};
    const mathjax = () =>
      Object.keys(createRequire(${JSON.stringify(`${SRC}/`)}).cache).some((file) => file.endsWith("tex-mathjax.ts"));
    const engine = await engineClient(await compileEngine((url) => readFile(url)));
    ${body}
  `;
  const run = spawnSync("node", ["--input-type=module", "-e", script], { encoding: "utf8" });
  expect(run.stderr).toBe("");
  const printed: unknown = JSON.parse(run.stdout);
  return printed;
}

test("after lazyTex, the first formula loads MathJax, and not the code before it", { timeout: 30_000 }, () => {
  expect(
    inNode(`
      lazyTex();
      const before = mathjax();
      const parts = texGlyphs(engine, "MathTex", ["x^2", "y"], [" ", ""], 48).length;
      console.log(JSON.stringify({ before, parts, after: mathjax() }));
    `),
  ).toEqual({ before: false, parts: 2, after: true });
});

test("a formula that does not parse is a aula error, with MathJax loaded by require", { timeout: 30_000 }, () => {
  expect(
    inNode(`
      lazyTex();
      try {
        texGlyphs(engine, "MathTex", ["\\\\frac{"], [""], 48);
      } catch (error) {
        console.log(JSON.stringify({ name: error.name, message: error.message, hint: typeof error.hint }));
      }
    `),
  ).toEqual({
    name: "AulaError",
    message: expect.stringContaining('MathTex: "\\frac{", does not parse') as unknown,
    hint: "string",
  });
});

test("with no lazyTex and no loadTex, a formula is an error with the fix", { timeout: 30_000 }, () => {
  expect(
    inNode(`
      try {
        texGlyphs(engine, "MathTex", ["x"], [""], 48);
      } catch (error) {
        console.log(JSON.stringify({ message: error.message, hint: error.hint, loaded: mathjax() }));
      }
    `),
  ).toEqual({
    message: "MathJax is not loaded",
    hint: "in Node, make the engine with nodeEngine() of @beff/aula/node",
    loaded: false,
  });
});
