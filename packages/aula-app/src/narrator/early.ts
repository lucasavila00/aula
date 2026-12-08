// The early request for aula-voice's weight file. The build writes this classic script into the
// `<head>` of `index.html` (vite.ts), so the 34 MB download starts at the first byte of the HTML:
// in parallel with the 3 MB entry script, esbuild and the engine, not after them. The app reads
// the request from `window.aulaVoice` (src/services.ts) and gives the bytes to the narrator
// worker, so the file is downloaded once, with the browser's normal cache rules (a plain `fetch`).
// `url` is the content-hashed name (`AULA_VOICE_WEIGHTS.path` / `SERVER_WEIGHTS_PATH`), so a new
// model gets a new URL and an old cached file cannot ride along with a new app (#623).

import { registerIsolation } from "../isolation/register.ts";

/** The script for the head, for the weight file at `url` (a path or a URL: resolved against the
 * page's base, as the page's other files are). It first runs `registerIsolation`
 * (src/isolation/register.ts): the download starts only when the page will not load again for
 * cross-origin isolation, so the first visit downloads the file one time. `window.aulaVoice` is
 * the request from the start, and it waits for the download to start. The `catch` marks the
 * request as handled, so a failure that comes before the app starts is not lost as an unhandled
 * rejection: the app reads the same request and shows the failure. */
export function voiceScript(url: string): string {
  return `(function(){var start;var p=new Promise(function(resolve){start=function(){if(!resolve)return;resolve(fetch(new URL(${JSON.stringify(url)},document.baseURI)));resolve=null}});p.catch(function(){});window.aulaVoice=p;(${registerIsolation.toString()})(window,start)})();`;
}
