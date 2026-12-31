// The load of a file of a voice or of a sound output. A file that does not load is a `FileError` with its URL, so the page
// can name it.

import { settled } from "aula-contract/either";
import { FileError } from "aula-ui/crash";

/** The value of `load`, which loads the file at `url`. A load that fails is a `FileError`, with the error of the browser as
 * its cause. */
export async function loadFile<T>(url: string, load: () => Promise<T>): Promise<T> {
  const loaded = await settled(load());
  if (loaded._tag === "Left") throw new FileError(url, loaded.left);
  return loaded.right;
}
