// The load of a file in a page or in a worker: of a voice, of a sound output, of the player and of a video. A file that does
// not load is a `FileError` with its URL, so the page can name it.

import { settled } from "aula-contract/either";
import { FileError } from "aula-ui/crash";

/** The value of `load`, which loads the file at `url`. A load that fails is a `FileError`, with the error of the browser as
 * its cause. */
export async function loadFile<T>(url: string, load: () => Promise<T>): Promise<T> {
  const loaded = await settled(load());
  if (loaded._tag === "Left") throw new FileError(url, loaded.left);
  return loaded.right;
}

/** `response`, when its status is that of a file. A wrong status is an error with its number, and not with the text of the
 * answer: a static host can send a full HTML page. */
export function fileResponse(response: Response): Response {
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return response;
}

/** The bytes of the file at `url`, from `get` (a `fetch`). A file that does not load is a `FileError`. */
export const fileBytes = (url: string, get: (url: string) => Promise<Response>): Promise<Uint8Array<ArrayBuffer>> =>
  loadFile(url, async () => new Uint8Array(await fileResponse(await get(url)).arrayBuffer()));
