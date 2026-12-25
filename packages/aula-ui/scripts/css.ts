// The one Tailwind build of the repository (#2156). It compiles src/app.css, with every package
// that has classes as its source, into generated/app.css (ignored by Git). The apps copy that file
// and do not run Tailwind themselves. `pnpm install` runs it in the prepare script of this
// package; `pnpm --filter aula-ui build:css` runs it alone.
//
// It also compiles generated/skeleton.css, from the same tokens: only the classes of the skeletons that a prebuilt page of
// the player shows before it has the stylesheet, and only the tokens that they use. The build of the player puts it into
// the page.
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

/** `text` with `to` in place of `from`, which it has. */
const replaced = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`app.css has no ${from}`);
  return text.replace(from, to);
};
// No reset and no Kumo. The order of the layers is the one of the stylesheet, which comes later.
const LAYERS = `@layer properties, theme, base, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities) source(none);`;
const early = [
  ['@import "tailwindcss";', LAYERS],
  ['@import "@cloudflare/kumo/styles/kumo-binding";', ""],
  ["@theme inline static", "@theme inline"],
].reduce((text, [from = "", to = ""]) => replaced(text, from, to), css);
const player = fileURLToPath(new URL("../../aula-player/src", import.meta.url));
const skeleton = await compile(early, { base, onDependency: () => undefined });
const classes = new Scanner({
  sources: ["layout.ts", "splash/skeleton.ts"].map((pattern) => ({ base: player, pattern, negated: false })),
}).scan();
await writeFile(
  fileURLToPath(new URL("../generated/skeleton.css", import.meta.url)),
  optimize(skeleton.build(classes), { minify: true }).code,
);
