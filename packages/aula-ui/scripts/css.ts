// The one Tailwind build of the repository (#2156). It compiles src/app.css, with every package
// that has classes as its source, into generated/app.css (ignored by Git). The apps copy that file
// and do not run Tailwind themselves. `pnpm install` runs it in the prepare script of this
// package; `pnpm --filter aula-ui build:css` runs it alone.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

const entry = fileURLToPath(new URL("../src/app.css", import.meta.url));
const output = fileURLToPath(new URL("../generated/app.css", import.meta.url));
const base = dirname(entry);
const css = await readFile(entry, "utf8");
const compiler = await compile(css, { base, onDependency: () => undefined });
const fallback = { base, pattern: "**/*", negated: false };
const sources = [
  ...(compiler.root === "none" ? [] : compiler.root == null ? [fallback] : [{ ...compiler.root, negated: false }]),
  ...compiler.sources,
];
const candidates = new Scanner({ sources }).scan();
const built = optimize(compiler.build(candidates), { minify: true }).code;
await mkdir(dirname(output), { recursive: true });
await writeFile(output, built);
