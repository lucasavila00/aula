// The Tailwind build of each app (ADR 37). Tailwind compiles the one entry, src/app.css, with the classes of this
// package and of Kumo, which the entry names, and with those of the files that the app gives. An app has no CSS file and
// no Tailwind of its own.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

/** The files of a package that have Tailwind classes: folders, files and patterns in `folder`. */
export interface ClassFiles {
  folder: string;
  files: readonly string[];
}

const base = fileURLToPath(new URL("../src", import.meta.url));
const entry = readFileSync(new URL("../src/app.css", import.meta.url), "utf8");

/** The CSS that Tailwind makes from `css` for the classes that its `@source` lines and `packages` have. */
async function built(css: string, packages: readonly ClassFiles[]): Promise<string> {
  const compiler = await compile(css, { base, onDependency: () => undefined });
  const sources = packages.flatMap(({ folder, files }) =>
    files.map((pattern) => ({ base: folder, pattern, negated: false })),
  );
  const classes = new Scanner({ sources: [...compiler.sources, ...sources] }).scan();
  return optimize(compiler.build(classes), { minify: true }).code;
}

/** The stylesheet of an app that shows the classes of `packages`. */
export const stylesheet = (...packages: readonly ClassFiles[]): Promise<string> => built(entry, packages);

/** `text` with `to` in place of `from`, which it has. */
const replaced = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`app.css has no ${from}`);
  return text.replace(from, to);
};
// No reset and no Kumo. The order of the layers is the one of the stylesheet, which comes later.
const LAYERS = `@layer properties, theme, base, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities) source(none);`;

/** The CSS that a page has before it loads its stylesheet: only the classes of `early` and the tokens that they use. */
export const earlyStyles = (early: ClassFiles): Promise<string> =>
  built(
    [
      ['@import "tailwindcss";', LAYERS],
      ['@import "@cloudflare/kumo/styles/kumo-binding";', ""],
      ['@source "./";', ""],
      ['@source "../node_modules/@cloudflare/kumo/dist/**/*.{js,jsx,ts,tsx}";', ""],
      ["@theme inline static", "@theme inline"],
    ].reduce((text, [from = "", to = ""]) => replaced(text, from, to), entry),
    [early],
  );
