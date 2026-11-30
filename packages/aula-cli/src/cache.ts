// aula's user cache folder: Kokoro's model files (`models/`). aula keeps no narration on disk:
// `render` narrates in its own run, and the web app keeps its narrations in the browser.

import path from "node:path";

/** The user cache folder of aula on `platform`: `~/Library/Caches/aula` on macOS,
 * `%LOCALAPPDATA%\aula` on Windows, and `$XDG_CACHE_HOME/aula` or `~/.cache/aula` elsewhere. */
export function userCache(
  platform: string,
  home: string,
  variables: Readonly<Record<string, string | undefined>>,
): string {
  if (platform === "darwin") return path.join(home, "Library", "Caches", "aula");
  if (platform === "win32") return path.join(variables["LOCALAPPDATA"] ?? path.join(home, "AppData", "Local"), "aula");
  const xdg = variables["XDG_CACHE_HOME"];
  return path.join(xdg !== undefined && path.isAbsolute(xdg) ? xdg : path.join(home, ".cache"), "aula");
}
