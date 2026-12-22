// The shared parts of the Vite builds of aula's React code: the player (aula-player/vite.ts), the
// aula-cloud web app (aula-cloud-client/vite.config.ts) and the Storybook
// (aula-storybook/vite.config.ts). They are the React Compiler plugin (ADR 35) and the names of the
// built files (ADR 44). The one Tailwind entry of the repository is packages/aula-ui/src/app.css
// (#2156).
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { basename, join, relative } from "node:path";

import babel from "@rolldown/plugin-babel";
import reactCompilerPlugin from "babel-plugin-react-compiler";

import { getEngine } from "../src/load.ts";
import { pageEngine } from "../test/page-engine.ts";

/** The React Compiler plugin of a Vite build: it compiles every `.ts` and `.tsx` file under
 * `packages/`, so a new React file or package needs no change here. It skips `node_modules` and
 * the vendored Kumo block (aula-cloud-client/src/kumo/), which the React lint does not check.
 * The compiler changes only components (they return JSX) and hooks (`use` and a capital letter),
 * so a file with no JSX tag end (`</`, `/>`) and no hook name skips Babel: a cheap check of its
 * text. Babel runs before Vite's Oxc transform strips the TypeScript types. */
export function reactCompiler(): ReturnType<typeof babel> {
  return babel({
    include: /\/packages\/[^?]*\.tsx?$/,
    exclude: [/\/node_modules\//, /\/packages\/aula-cloud-client\/src\/kumo\//],
    presets: [
      {
        preset: () => ({ plugins: [reactCompilerPlugin] }),
        rolldown: { filter: { code: /\buse[A-Z]|<\/|\/>/ } },
      },
    ],
  });
}

/** `text` with the new name of each name of `names`. */
const replaced = (text: string, names: ReadonlyMap<string, string>): string =>
  [...names].reduce((next, [before, after]) => next.replaceAll(before, after), text);

/** Gives each file that a build wrote in `folder` the hash of its content in its name, and puts the
 * last names in each file that names one: `named-files` of the engine gives a file its name after
 * each file that it names. The build must give each file the name `<name>-[hash].<ext>`: that hash
 * is not of the last bytes. `slots` gives the name that the build wrote for a text of the code.
 * `readers` are the other files that name files of `folder` (the pages, the manifest). Gives the
 * last name of each file (without its folder), by the name that the build wrote. */
export async function nameFiles(
  folder: string,
  readers: readonly string[],
  slots: ReadonlyMap<string, string>,
): Promise<ReadonlyMap<string, string>> {
  const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .filter((path) => !readers.includes(join(folder, path)))
    .toSorted();
  const bundled = await Promise.all(
    paths.map(async (path) => {
      const bytes = await fs.readFile(join(folder, path));
      const content = /\.(js|css|json)$/.test(path)
        ? { tag: "text" as const, val: replaced(bytes.toString("utf8"), slots) }
        : { tag: "sha256" as const, val: createHash("sha256").update(bytes).digest("hex") };
      return { path, content };
    }),
  );
  const names = new Map<string, string>();
  const named = getEngine(await pageEngine()).site.namedFiles(bundled);
  for (const [index, { path, text }] of named.entries()) {
    const before = paths[index] ?? "";
    names.set(basename(before), basename(path));
    await fs.rename(join(folder, before), join(folder, path));
    if (text != null) await fs.writeFile(join(folder, path), text);
  }
  for (const file of readers) await fs.writeFile(file, replaced(await fs.readFile(file, "utf8"), names));
  return names;
}
