// The Tailwind build of the web apps whose build is not Vite: the Cloudflare Worker's web app
// (aula-cloud-worker/scripts/build.ts) and the homepage (aula-homepage/build.ts). The player's
// build and the Storybook use `@tailwindcss/vite`. All of them build from the shared theme and
// base of src/web.css (#1969).
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

/** What compileWebCss needs: the app's folder (the root of the files that Tailwind scans) and
 * whether it minifies the CSS (a build does). */
interface CompileWebCssOptions {
  readonly root: string;
  readonly minify?: boolean | null | undefined;
}

/** Compiles the Tailwind stylesheet `file` of the app in `root`: the theme and base of its
 * imports, then the utilities that the files of `root` (and the `@source` lines of its CSS)
 * use. */
export async function compileWebCss(file: string, options: CompileWebCssOptions): Promise<string> {
  const absolute = resolve(file);
  const base = dirname(absolute);
  const css = await readFile(absolute, "utf8");
  const compiler = await compile(css, { base, onDependency: () => undefined });
  const fallback = { base: resolve(options.root), pattern: "**/*", negated: false };
  const sources = [
    ...(compiler.root === "none" ? [] : compiler.root == null ? [fallback] : [{ ...compiler.root, negated: false }]),
    ...compiler.sources,
  ];
  const candidates = new Scanner({ sources }).scan();
  const output = compiler.build(candidates);
  return options.minify === false ? output : optimize(output, { minify: true }).code;
}
