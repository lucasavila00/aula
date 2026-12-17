// The request for aula-voice's weight file. The build writes this classic script into the
// `<head>` of `index.html` (vite.ts). The script is the one place that starts the 34 MB download
// (`startVoiceRequest`, voice-request.ts, a lazy of the page's `Lazy.scope`). On a page that plays
// a video (`VIDEO_PAGE_MARK`, which `aula site` writes), it starts at the first byte of the HTML:
// in parallel with the 3 MB entry script, esbuild and the engine, not after them. Another page
// (the landing page, the page of a series) does not download it. The app calls
// `window.aulaVoice()` when it opens a video (src/services.ts): that starts the same request on
// any page, and gives the request that is already in progress on a video page. The app gives the
// bytes to the narrator worker, so the file is downloaded once. The URL holds the SHA-256 of the
// file (`<host><sha256>/aula-voice.avw`), so a new model gets a new URL and an old file cannot ride
// along with a new app (#623). The page keeps the file in Cache Storage by its URL
// (src/asset-cache.ts, #961): the script takes the kept copy when there is one.

import { buildSync } from "esbuild-wasm";

import { VIDEO_PAGE_MARK } from "aula-site";
import { HOSTS_ID } from "aula-voice";

import { ASSET_CACHE } from "../asset-cache.ts";
import type { VoiceRequestConfig, VoiceScriptWeights } from "./voice-request.ts";

/** The script for the head: voice-request.ts, bundled with esbuild into one classic script that
 * runs `startVoiceRequest` on `window`, for the weight file at `path` (`<sha256>/<file>`) and the
 * rows `byLanguage`, embedded as data. */
export function voiceScript(path: string, byLanguage: Readonly<Record<string, VoiceScriptWeights>>): string {
  const config: VoiceRequestConfig = {
    path,
    byLanguage,
    hostsId: HOSTS_ID,
    cache: ASSET_CACHE,
    videoMark: VIDEO_PAGE_MARK,
  };
  const entry = `import { startVoiceRequest } from "./voice-request.ts";\nstartVoiceRequest(window, ${JSON.stringify(config)});\n`;
  const { outputFiles } = buildSync({
    stdin: { contents: entry, resolveDir: import.meta.dirname, loader: "ts", sourcefile: "voice-script.ts" },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    minify: true,
    legalComments: "none",
  });
  const [script] = outputFiles;
  if (script == null) throw new Error("esbuild gave no voice script");
  return script.text.trim();
}
