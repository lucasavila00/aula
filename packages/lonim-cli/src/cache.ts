// lonim's cache folder: the work files of the commands (the narration, the Lottie files and the
// chapter videos). It is the user cache folder, not the temporary folder: a narration takes
// minutes, and the system empties the temporary folder at restart.
//
// <user cache>/lonim/<workspace folder name>-<hash of its path>/<project slug>/
//   narration/<hash of the spoken text>/   script.json, narration.wav, narration.meta.json
//   work-<pid>/                            the Lottie files and chapter videos of one command
//
// A narration is keyed by its spoken text, so a narration of an older text is never used.

import { createHash } from "node:crypto";
import path from "node:path";

/** The user cache folder of lonim on `platform`: `~/Library/Caches/lonim` on macOS,
 * `%LOCALAPPDATA%\lonim` on Windows, and `$XDG_CACHE_HOME/lonim` or `~/.cache/lonim` elsewhere. */
export function userCache(
  platform: string,
  home: string,
  variables: Readonly<Record<string, string | undefined>>,
): string {
  if (platform === "darwin") return path.join(home, "Library", "Caches", "lonim");
  if (platform === "win32") return path.join(variables["LOCALAPPDATA"] ?? path.join(home, "AppData", "Local"), "lonim");
  const xdg = variables["XDG_CACHE_HOME"];
  return path.join(xdg !== undefined && path.isAbsolute(xdg) ? xdg : path.join(home, ".cache"), "lonim");
}

/** A short hash of `text`, for folder names. */
export const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** The cache folder of the workspace at `root`, in lonim's cache folder `cacheRoot`. */
export function workspaceCache(cacheRoot: string, root: string): string {
  return path.join(cacheRoot, `${path.basename(root) || "root"}-${hashOf(root)}`);
}
