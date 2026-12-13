// A temporary folder of one scope: `await using` removes it at the end of the scope, also when an
// error leaves the scope.

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "@beff/aula-video/node";

/** A temporary folder at `path`. */
export interface TempFolder extends AsyncDisposable {
  readonly path: string;
}

/** Makes a new folder whose path starts with `prefix` (`mkdtemp`). Disposing it removes the folder
 * and its files. */
export async function tempFolder(capabilities: Capabilities<FsCapability>, prefix: string): Promise<TempFolder> {
  const folder = await capabilities.fs.mkdtemp(prefix);
  return {
    path: folder,
    [Symbol.asyncDispose]: () => capabilities.fs.rm(folder, { recursive: true, force: true }),
  };
}
