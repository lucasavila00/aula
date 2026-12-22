// The npm package ships each file one time (#956, #1602). The engine's files (its wasm, the G2P
// data) are in src/generated/ for the CLI and the license notices in licenses/, and the build of the
// web app (web/site/) has copies of them under other names. `shareCopies` removes each file of web/
// that has the same bytes as a file before it, and writes the list of removed files in
// `web/shared.json`: the path of each one, to the path of the copy that stays. `siteFiles`
// (src/build.ts) reads a removed file from that copy. `playerFiles` gives the place in the package of
// each file of the player: the published package.json has it (`aulaPlayer`), so aula-cloud takes the
// player from npm with no rule about the folders of the package.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { type AulaPlayer, NPM_FOLDER } from "aula-cloud-core";

import { SHARED } from "../src/package.ts";

/** The files under `folder`, sorted, as absolute paths. */
function files(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
}

const sha256 = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Removes from `root/web/` each file with the same bytes as a file of `root/licenses/`, of
 * `root/src/` or an earlier file of `root/web/`, and writes `root/web/shared.json`. Returns its
 * content: the path of each removed file, to the path of the copy that stays (both from `root`, with
 * `/`). */
export function shareCopies(root: string): Record<string, string> {
  const path = (file: string): string => relative(root, file).split(sep).join("/");
  const first = new Map<string, string>();
  const shared: Record<string, string> = {};
  for (const folder of ["licenses", "src", "web"]) {
    for (const file of files(join(root, folder))) {
      const hash = sha256(file);
      const kept = first.get(hash);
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

/** The files of the player of the package whose dist/ is `root`, after `shareCopies` gave `shared`:
 * each path in `aula-npm/`, to the file of the package that has its bytes. */
export function playerFiles(root: string, shared: Readonly<Record<string, string>>): AulaPlayer["files"] {
  const player = `web/site/${NPM_FOLDER}`;
  const own = files(join(root, player)).map((file) => relative(root, file).split(sep).join("/"));
  const paths = [...own, ...Object.keys(shared).filter((path) => path.startsWith(player))].toSorted();
  return Object.fromEntries(
    paths.map((path) => {
      const file = shared[path] ?? path;
      return [path.slice(player.length), { file: `dist/${file}`, sha256: sha256(join(root, file)) }];
    }),
  );
}
