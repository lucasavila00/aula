// The early request for aula-voice's weight file. The build writes this classic script into the
// `<head>` of `index.html` (vite.ts), so the 34 MB download starts at the first byte of the HTML:
// in parallel with the 3 MB entry script, esbuild and the engine, not after them. The app reads
// the request from `window.aulaVoice` (src/services.ts) and gives the bytes to the narrator
// worker, so the file is downloaded once. `url` is the content-hashed name
// (`AULA_VOICE_WEIGHTS.path` / `SERVER_WEIGHTS_PATH`), so a new model gets a new URL and an old
// cached file cannot ride along with a new app (#623). The page keeps the file in Cache Storage
// by its URL (src/asset-cache.ts): this script takes the kept copy when there is one.

import { ASSET_CACHE } from "../asset-cache.ts";
import { registerIsolation } from "../isolation/register.ts";

/** The script for the head, for the weight file at `url` (a path or a URL: resolved against the
 * page's base, as the page's other files are). The request is the copy in the page's
 * `ASSET_CACHE`, or a plain `fetch` when there is none. It first runs `registerIsolation`
 * (src/isolation/register.ts): the download starts only when the page will not load again for
 * cross-origin isolation, so the first visit downloads the file one time. `window.aulaVoice` is
 * the file's full URL and its request from the start, and the request waits for the download to start. The `catch` marks the
 * request as handled, so a failure that comes before the app starts is not lost as an unhandled
 * rejection: the app reads the same request and shows the failure. */
export function voiceScript(url: string): string {
  const get = `function(u){var net=function(){return fetch(u)};if(!window.caches)return net();return caches.open(${JSON.stringify(ASSET_CACHE)}).then(function(c){return c.match(u)}).then(function(r){return r||net()},net)}`;
  return `(function(){var start;var u=new URL(${JSON.stringify(url)},document.baseURI).href;var get=${get};var p=new Promise(function(resolve){start=function(){if(!resolve)return;resolve(get(u));resolve=null}});p.catch(function(){});window.aulaVoice={url:u,response:p};(${registerIsolation.toString()})(window,start)})();`;
}
