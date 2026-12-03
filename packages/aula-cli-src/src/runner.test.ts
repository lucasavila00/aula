import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

// The fixture chapters run under plain Node (fixtures/errors/render.ts), as the CLI runs them.
// docs/agents/cli.md shows say-first.diagnostic.txt.
const script = fileURLToPath(new URL("fixtures/errors/render.ts", import.meta.url));
const parsed: unknown = JSON.parse(execFileSync("node", [script], { encoding: "utf8" }));
const rendered = Array.isArray(parsed) ? parsed.map(String) : [];

test("an engine rule names the chapter line", async () => {
  await expect(rendered[0]).toMatchFileSnapshot("fixtures/errors/say-first.diagnostic.txt");
});

test("a wrong argument names the function and the parameter at the chapter line", async () => {
  await expect(rendered[1]).toMatchFileSnapshot("fixtures/errors/not-finite.diagnostic.txt");
});

test("an error in an updater is rethrown with its own stack", async () => {
  await expect(rendered[2]).toMatchFileSnapshot("fixtures/errors/updater-throws.diagnostic.txt");
});

test("an Error from kit code is reported at the chapter line", async () => {
  await expect(rendered[3]).toMatchFileSnapshot("fixtures/errors/kit-error.diagnostic.txt");
});

test("an engine rule names the line of its row", async () => {
  await expect(rendered[4]).toMatchFileSnapshot("fixtures/errors/empty-paragraph.diagnostic.txt");
});

test("LaTeX that does not parse names the part at the chapter line", async () => {
  await expect(rendered[5]).toMatchFileSnapshot("fixtures/errors/bad-latex.diagnostic.txt");
});

test("a row made while a move runs names its line", async () => {
  await expect(rendered[6]).toMatchFileSnapshot("fixtures/errors/row-in-move.diagnostic.txt");
});

test("a show before the first say of its paragraph names its line", async () => {
  await expect(rendered[7]).toMatchFileSnapshot("fixtures/errors/show-first.diagnostic.txt");
});

test("a bad pronounce in a heading names the line of the heading's say", async () => {
  await expect(rendered[8]).toMatchFileSnapshot("fixtures/errors/bad-heading.diagnostic.txt");
});

test("a project module whose default export defineProject did not make names the module", async () => {
  await expect(rendered[9]).toMatchFileSnapshot("fixtures/broken/diagnostic.txt");
});

test("a bad pronounce in the title names the line of the title's say", async () => {
  await expect(rendered[10]).toMatchFileSnapshot("fixtures/errors/bad-title.diagnostic.txt");
});
