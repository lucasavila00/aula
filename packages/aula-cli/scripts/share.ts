// The npm package ships each file one time (#956). The engine's files (its wasm, the G2P data)
// are in src/generated/ for the CLI, and the build of the web app (web/site/) has copies of them
// under other names. `shareCopies` removes each file of web/ that has the same bytes as a file
// before it, and writes the list of removed files in `web/shared.json`: the path of each one, to
// the path of the copy that stays. `siteFiles` (src/site.ts) reads a removed file from that copy
// (`packageFile` in src/package.ts).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { SHARED } from "../src/package.ts";

/** The files under `folder`, sorted, as absolute paths. */
function files(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
}

/** Removes from `root/web/` each file with the same bytes as a file of `root/licenses/`,
 * `root/src/` or an earlier
 * file of `root/web/`, and writes `root/web/shared.json`. Returns its
 * content: the path of each removed file, to the path of the copy that stays (both from `root`,
 * with `/`). */
export function shareCopies(root: string): Record<string, string> {
  const path = (file: string): string => relative(root, file).split(sep).join("/");
  const first = new Map<string, string>();
  const shared: Record<string, string> = {};
  for (const folder of ["licenses", "src", "web"]) {
    for (const file of files(join(root, folder))) {
      const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
      const kept = first.get(sha256);
      if (kept == null) first.set(sha256, path(file));
      else if (folder === "web") {
        shared[path(file)] = kept;
        rmSync(file);
      }
    }
  }
  writeFileSync(join(root, SHARED), `${JSON.stringify(shared, null, 2)}\n`);
  return shared;
}
