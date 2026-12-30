// The project of the fixtures, and copies of it: one video in a project of its own, with the kit of the fixtures in the project, and a whole
// project with its packages.
import * as fs from "node:fs/promises";
import { findPackageJSON } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The project of the fixtures. */
export const FIXTURES = path.dirname(fileURLToPath(import.meta.resolve("fixture-videos/aula.json")));

/** The example kit: its folder has the module of its package. */
const KIT = path.dirname(fileURLToPath(import.meta.resolve("example-kit")));

/** Copies the folder `fixtures/<name>` to `folder` and the example kit to `kit`. The modules of the copy import
 * the copy of the kit. */
export async function copiedFixture(name: string, folder: string, kit: string): Promise<void> {
  await fs.cp(path.join(FIXTURES, name), folder, { recursive: true });
  await fs.cp(KIT, kit, { recursive: true });
  for (const file of (await fs.readdir(folder)).filter((one) => one.endsWith(".ts"))) {
    const at = path.join(folder, file);
    const text = await fs.readFile(at, "utf8");
    await fs.writeFile(at, text.replace('"example-kit"', `"./${path.relative(folder, kit)}/index.ts"`));
  }
}

/** The package.json of each package of this repository that its projects import, next to aula. */
const PACKAGES = {
  "@beff/aula-method": findPackageJSON("@beff/aula-method", import.meta.url),
  "example-kit": findPackageJSON("example-kit", import.meta.url),
  "fixture-videos": findPackageJSON("fixture-videos", import.meta.url),
};

/** Copies the folder `source` to `to`, with no `node_modules`. */
const copy = (source: string, to: string): Promise<void> =>
  fs.cp(source, to, {
    recursive: true,
    filter: (file) => path.basename(file) !== "node_modules",
  });

/** Copies the project in the folder `from` to `folder`, with its packages in `node_modules`. In the
 * repository they are links to other folders, and the sandbox of `aula build-cloud` reads only the project. */
export async function installedProject(from: string, folder: string): Promise<void> {
  await copy(from, folder);
  for (const [name, manifest] of Object.entries(PACKAGES)) {
    if (manifest == null) throw new Error(`the package ${name} is not there: run pnpm install`);
    // The manifest is behind a link of pnpm: a copy of that link is a path out of the project.
    await copy(await fs.realpath(path.dirname(manifest)), path.join(folder, "node_modules", name));
  }
}
