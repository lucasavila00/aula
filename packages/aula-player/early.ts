// The request for aula-voice's weight file. The build writes this classic script into the
// `<head>` of `index.html` (vite.ts), and `player_page` of aula-site removes it from a prebuilt page. The script is the one place that starts the 34 MB download
// (`startVoiceRequest`, src/narrator/voice-request.ts, a lazy of the page's `Lazy.scope`). On a
// page that plays a video (`VIDEO_PAGE_MARK`, which `aula build` writes), it starts at the first
// byte of the HTML: in parallel with the 3 MB entry script and the engine, not after them.
// Another page
// (the landing page, the page of a playlist) does not download it. The app calls
// `window.aulaVoice()` when it opens a video (src/services.ts): that starts the same request on
// any page, and gives the request that is already in progress on a video page. The app gives the
// bytes to the narrator worker, so the file is downloaded once. The page's data (`PageData.live`,
// src/page-data.ts) has the URL, which holds the SHA-256 of the file, so a new model gets a new URL
// and an old file cannot ride along with a new app (#623). The page keeps the file in Cache
// Storage by its URL (src/asset-cache.ts, #961): the script takes the kept copy when there is one.

import { join } from "node:path";

import { build } from "rolldown";

import { PAGE_DATA_ID, VIDEO_PAGE_MARK } from "aula-engine";

import { ASSET_CACHE } from "./src/asset-cache.ts";
import type { VoiceRequestConfig } from "./src/narrator/voice-request.ts";

/** The script for the head: voice-request.ts, bundled into one classic script that
 * runs `startVoiceRequest` on `window`, with the file name of the service worker of isolation at the
 * site root (`isolationWorker`) and the message of a page that is not cross-origin
 * isolated in each language (`isolationError`, by tag). */
export function voiceScript(isolationWorker: string, isolationError: Record<string, string>): Promise<string> {
  const config: VoiceRequestConfig = {
    pageDataId: PAGE_DATA_ID,
    cache: ASSET_CACHE,
    videoMark: VIDEO_PAGE_MARK,
    isolationWorker,
    isolationError,
  };
  return headScript(
    `import { startVoiceRequest } from "./src/narrator/voice-request.ts";\nstartVoiceRequest(window, ${JSON.stringify(config)});\n`,
  );
}

/** The script, only in the pages of a static host (`hostPage` of vite.ts removes it from the page of another host), that compares the version of the page with the server when the page opens
 * (src/site-version.ts): the browser can open an old copy of a page from its cache, whose files are
 * not on the server any more. It is inline, because the entry script can be one of those files. */
export function versionScript(): Promise<string> {
  return headScript(`import { loadNewVersion } from "./src/site-version.ts";
void loadNewVersion(window, { root: document.baseURI, pageDataId: ${JSON.stringify(PAGE_DATA_ID)} }, () => false);
`);
}

/** The module `entry`, bundled into one classic script for the head of the page. */
async function headScript(entry: string): Promise<string> {
  const input = join(import.meta.dirname, "head-script.ts");
  const {
    output: [script],
  } = await build({
    input,
    platform: "browser",
    plugins: [
      { name: "entry", resolveId: (id) => (id === input ? id : null), load: (id) => (id === input ? entry : null) },
    ],
    write: false,
    output: { format: "iife", minify: true, comments: false },
  });
  return script.code.trim();
}
