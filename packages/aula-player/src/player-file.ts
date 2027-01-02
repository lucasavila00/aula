// The load of a file of the player (its code, its WebAssembly), in the page and in a worker. Each name of these files has a
// hash of its content, and a deploy removes the files of the version before it, so an open page can ask for a file that is
// not there. The failure is a `FileError`: the page then compares its version with the server (ADR 43, app.ts).

import { fileResponse, loadFile } from "@beff/aula-voice/prepared";
import { settled } from "aula-contract/either";

/** The value of `load`, which loads the file of the player at `url`. The `FileError` of a load that fails goes to the one
 * handler of the page or of the worker (`reportError`) and up to the caller: an error of a task goes to the page as text,
 * so the handler gets it first, as it is. */
export async function playerFile<T>(url: string, load: () => Promise<T>): Promise<T> {
  const value = await settled(loadFile(url, load));
  if (value._tag === "Right") return value.right;
  reportError(value.left);
  throw value.left;
}

/** The response of the file of the player at `url`, from `get` (a `fetch`). */
export const fetchPlayerFile = (url: string, get: (url: string) => Promise<Response>): Promise<Response> =>
  playerFile(url, async () => fileResponse(await get(url)));
