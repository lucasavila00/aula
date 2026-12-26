// The entry of a repository: the module that `aula.json` names, a video (`AulaVideo`) or a playlist (`AulaPlaylist`),
// and the videos that it imports. No folder is scanned.

import { type Diagnostic, error } from "aula-engine";
import type { ModulesInput } from "aula-engine/site";

/** The entry module of a repository, which is no file: its path from the root of the tree, and its text;
 * the folder of `aula.json` from the root: `""` for the root; and the code on stdin of `aula draw`. */
export type RepositoryEntry = Pick<ModulesInput, "entry" | "text" | "folder" | "stdin">;

/** The folder of a path from the root. */
export function dirname(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

/** The error of a folder with no `aula.json`. */
export const noAulaJson = (folder: string): Diagnostic =>
  error(`no aula.json in ${folder}`, {
    code: "no-aula-json",
    hint: `create ${folder}/aula.json: {"entry": "./video.ts", "theme": "./theme.ts", "language": "en"}. "entry" names the module whose default export is AulaVideo(...) or AulaPlaylist(...).`,
  });

/** The hint of an entry module whose default export is not a video or a playlist. */
export const ENTRY_HINT =
  "write `export default AulaVideo({ id, title, music, chapters })`, `export default AulaPlaylist({ id, title, videos })` or `export default AulaLibrary({ id, title, playlists })`";
