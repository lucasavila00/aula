// Copies of the fixtures: one video in a project of its own, with the kit of the fixtures in the project, and a whole
// project with its packages.
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Copies the folder `fixtures/<name>` to `folder` and the example kit to `kit`. The modules of the copy import
 * the copy of the kit. */
export async function copiedFixture(name: string, folder: string, kit: string): Promise<void> {
  await fs.cp(path.join(ROOT, "fixtures", name), folder, { recursive: true });
  await fs.cp(path.join(ROOT, "examples/example-kit"), kit, { recursive: true });
  for (const file of (await fs.readdir(folder)).filter((one) => one.endsWith(".ts"))) {
    const at = path.join(folder, file);
    const text = await fs.readFile(at, "utf8");
    await fs.writeFile(at, text.replace('"example-kit"', `"./${path.relative(folder, kit)}/index.ts"`));
  }
}

/** The packages of this repository that its projects import, next to aula. */
const PACKAGES = {
  "@beff/aula-method": "packages/aula-method",
  "example-kit": "examples",
  "fixture-videos": "fixtures",
};

/** Copies the folder `source` of this repository to `to`, with no `node_modules`. */
const copy = (source: string, to: string): Promise<void> =>
  fs.cp(path.join(ROOT, source), to, {
    recursive: true,
    filter: (file) => path.basename(file) !== "node_modules",
  });

/** Copies the project in the folder `from` of this repository to `folder`, with its packages in `node_modules`. In the
 * repository they are links to other folders, and the sandbox of `aula build-cloud` reads only the project. */
export async function installedProject(from: string, folder: string): Promise<void> {
  await copy(from, folder);
  for (const [name, source] of Object.entries(PACKAGES)) await copy(source, path.join(folder, "node_modules", name));
}
