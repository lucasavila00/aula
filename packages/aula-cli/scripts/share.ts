// The npm package ships each file one time (#956, #1602). The engine's files (its wasm, the G2P
// data) are in src/generated/ for the CLI and the license notices in licenses/, the build of the
// web app (web/site/) has copies of them under other names, and it has copies of files of the
// package's dependencies (the wasm of phonon-tts). `shareCopies` removes each file of web/ that has the same bytes as a file of a
// dependency or a file before it, and writes the list of removed files in `web/shared.json`: the
// path of each one, to the path of the copy that stays. A copy in a dependency is
// `node_modules/<name>/<path>`: the name of the dependency and the path in its folder. `siteFiles`
// (src/build.ts) reads a removed file from that copy (`packageFile` in src/package.ts). A license
// text belongs to its component: a notice that aula ships (licenses/, web/site/aula-npm/third-party-licenses/)
// is never shared with a file of a dependency, even with the same bytes.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { DEPENDENCY, SHARED } from "../src/package.ts";

/** The files under `folder`, sorted, as absolute paths. */
export function files(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
}

/** A license notice that aula ships, under the name of its component. */
const LICENSE = /(^|\/)(third-party-)?licenses\//;

const sha256 = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Removes from `root/web/` each file with the same bytes as a file of `dependencies` (the name
 * of a dependency and the path of a file in its folder, to the file), of `root/licenses/`, of `root/src/` or an
 * earlier file of `root/web/` (a license notice is not shared with a file of a dependency), and writes `root/web/shared.json`. Returns its content: the path of each removed
 * file, to the path of the copy that stays (both from `root`, with `/`; `node_modules/<name>/<path>`
 * for a file of a dependency). */
export function shareCopies(root: string, dependencies: Readonly<Record<string, string>>): Record<string, string> {
  const path = (file: string): string => relative(root, file).split(sep).join("/");
  const dependency = new Map<string, string>();
  for (const [specifier, file] of Object.entries(dependencies)) {
    const hash = sha256(file);
    if (!dependency.has(hash)) dependency.set(hash, DEPENDENCY + specifier);
  }
  const first = new Map<string, string>();
  const shared: Record<string, string> = {};
  for (const folder of ["licenses", "src", "web"]) {
    for (const file of files(join(root, folder))) {
      const hash = sha256(file);
      const kept = (LICENSE.test(path(file)) ? undefined : dependency.get(hash)) ?? first.get(hash);
      if (kept == null) first.set(hash, path(file));
      else if (folder === "web") {
        shared[path(file)] = kept;
        rmSync(file);
      }
    }
  }
  writeFileSync(join(root, SHARED), `${JSON.stringify(shared, null, 2)}\n`);
  return shared;
}
