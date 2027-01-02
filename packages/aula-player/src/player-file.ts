// The load of a file of the page: of the player (its code, its WebAssembly, its data), in the page and in a
// worker, and of a video. Each name of a file has a hash of its content, and a deploy removes the files of the
// version before it, so an open page can ask for a file that is not there. The failure is a
// `FileError`: the page then compares its version with the server (ADR 43, app.ts).

import { settled } from "aula-contract/either";
import { FileError } from "aula-ui/crash";

/** The value of `load`, which loads the file at `url`. A load that fails is a `FileError` with the browser's error as its
 * cause. */
async function loaded<T>(url: string, load: () => Promise<T>): Promise<T> {
  const value = await settled(load());
  if (value._tag === "Left") throw new FileError(url, value.left);
  return value.right;
}

/** The answer of `get` (a `fetch`) for the file at `url`. A wrong status is an error with its number, and not with the text
 * of the answer: a static host can send a full HTML page. */
const answerOf = async (url: string, get: (url: string) => Promise<Response>): Promise<Response> => {
  const answer = await get(url);
  if (!answer.ok) throw new Error(`HTTP ${String(answer.status)}`);
  return answer;
};

/** The bytes of the file at `url`, from `get` (a `fetch`). A file that does not load is a `FileError`. */
export const fileBytes = (url: string, get: (url: string) => Promise<Response>): Promise<Uint8Array<ArrayBuffer>> =>
  loaded(url, async () => new Uint8Array(await (await answerOf(url, get)).arrayBuffer()));

/** The value of `load`, which loads the file of the player at `url`. The `FileError` of a load that fails goes to the one
 * handler of the page or of the worker (`reportError`) and up to the caller: an error of a task goes to the page as text,
 * so the handler gets it first, as it is. */
export async function playerFile<T>(url: string, load: () => Promise<T>): Promise<T> {
  const value = await settled(loaded(url, load));
  if (value._tag === "Right") return value.right;
  reportError(value.left);
  throw value.left;
}

/** The response of the file of the player at `url`, from `get` (a `fetch`). */
export const fetchPlayerFile = (url: string, get: (url: string) => Promise<Response>): Promise<Response> =>
  playerFile(url, () => answerOf(url, get));
