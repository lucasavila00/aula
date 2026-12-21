// The load of a file of the player (its code, its WebAssembly, its data), in the page and in a
// worker. Each name of a file has the hash of the build, and a deploy removes the files of the
// build before it, so an open page can ask for a file that is not there. The failure is a
// `FileError`: the error screen names the file and says to load the page again (crash.ts).

import { settled } from "aula-engine/errors";
import { FileError } from "aula-ui/crash";

/** The value of `load`, which loads the file of the player at `url`. A load that fails is a
 * `FileError` with the browser's error as its cause. It goes to the one handler of the page or of
 * the worker (`reportError`) and up to the caller: an error of a task goes to the page as text, so
 * the handler gets it first, as it is. */
export async function playerFile<T>(url: string, load: () => Promise<T>): Promise<T> {
  const loaded = await settled(load());
  if (loaded._tag === "Right") return loaded.right;
  const error = new FileError(url, loaded.left);
  reportError(error);
  throw error;
}

/** The response of the file of the player at `url`, from `get` (`fetch`). */
export const fetchPlayerFile = (url: string, get: (url: string) => Promise<Response>): Promise<Response> =>
  playerFile(url, async () => {
    const response = await get(url);
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
    return response;
  });
