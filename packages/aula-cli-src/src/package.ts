// The folder of the package's files: the package folder in a checkout (this file is in src/), and
// dist/ in the npm package (the bundle is in dist/src/, and dist/ has copies of the files).

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "./capabilities.ts";

/** The package folder in a checkout; `dist/` in the npm package. */
export const PACKAGE = new URL("../", import.meta.url);

/** The list of the files that the npm package ships one time (scripts/share.ts): the path of each
 * file of web/ that is not in the package, to the path of the file with the same bytes. Both are
 * paths from the package folder. A checkout has no list: each file is in its place. */
export const SHARED = "web/shared.json";

/** The list of `SHARED` under `root`: empty when there is no list. */
export async function sharedFiles(
  capabilities: Capabilities<FsCapability>,
  root: URL = PACKAGE,
): Promise<Readonly<Record<string, string>>> {
  const list = new URL(SHARED, root);
  if (!capabilities.fs.existsSync(list)) return {};
  const shared: Record<string, string> = JSON.parse(await capabilities.fs.readFile(list, "utf8"));
  return shared;
}

/** The URL to read the package file `file` (a path from `root`) from: the file, or the file with
 * the same bytes when the package ships it one time. */
export function packageFile(shared: Readonly<Record<string, string>>, file: string, root: URL = PACKAGE): URL {
  return new URL(shared[file] ?? file, root);
}
