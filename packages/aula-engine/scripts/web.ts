// The shared Tailwind build of the homepage (aula-homepage/build.ts), whose build is not Vite,
// and the shared React Compiler plugin of the Vite builds of aula's React code (ADR 28): the
// player (aula-player/vite.ts), the aula-cloud web app (aula-cloud-client/vite.config.ts) and
// the Storybook (aula-storybook/vite.config.ts). All of them build from the shared theme and
// base of src/web.css (#1969).
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import babel from "@rolldown/plugin-babel";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import reactCompilerPlugin from "babel-plugin-react-compiler";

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

/** The React Compiler plugin of a Vite build, for the React source whose file path matches
 * `include` (Babel's pattern). A Vite config passes a pattern for its own React source only, so
 * vendored code such as Kumo is not compiled. Babel runs before Vite's Oxc transform strips the
 * TypeScript types. */
export function reactCompiler(include: RegExp | string): ReturnType<typeof babel> {
  return babel({ include, plugins: [reactCompilerPlugin] });
}
