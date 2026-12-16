// The request for aula-voice's weight file. The build writes this classic script into the
// `<head>` of `index.html` (vite.ts). The script is the one place that starts the 34 MB download.
// On a page that plays a video (`VIDEO_PAGE_MARK`, which `aula site` writes), it starts at the
// first byte of the HTML: in parallel with the 3 MB entry script, esbuild and the engine, not after
// them. Another page (the landing page, the page of a series) does not download it. The app calls
// `window.aulaVoice()` when it opens a video (src/services.ts): that starts the same request on
// any page, and gives the request that is already in progress on a video page. The app gives the
// bytes to the narrator worker, so the file is downloaded once. The URL holds the SHA-256 of the
// file (`<host><sha256>/aula-voice.avw`), so a new model gets a new URL and an old file cannot ride
// along with a new app (#623). The page keeps the file in Cache Storage by its URL
// (src/asset-cache.ts, #961): this script takes the kept copy when there is one.

import { VIDEO_PAGE_MARK } from "aula-site";
import { HOSTS_ID } from "aula-voice";

import { ASSET_CACHE } from "../asset-cache.ts";
import { ISOLATION_ERROR, ISOLATION_FAIL_MARK, registerIsolation } from "../isolation/register.ts";

/** The weight file of one narration language for the early download: its path in the cache
 * (`<sha256>/<file>`) and the `Hosts` field of its host. The build makes one row per language
 * whose pin differs from the default language's (`VOICE_HOST_FIELDS` of `aula-voice`
 * names the field): the script embeds the rows as data and looks the page's language up in them,
 * with `path` (the default language's file, on `voice`) as the fallback for every other tag. */
export interface VoiceScriptWeights {
  path: string;
  hostKey: string;
}

/** The script for the head, for the weight file at `path` (`<sha256>/<file>`) on the host of the
 * voice — or at the path of its language's row in `byLanguage`, on that row's host field: the host
 * is in the page's element `HOSTS_ID` (src/hosts.ts), which comes before this script, and is
 * resolved against the page's base, as the page's other files are. The request is
 * the copy in the page's `ASSET_CACHE`, or a plain `fetch` when there is none.
 * `window.aulaVoice()` gives the one request, and starts it. The script calls it at once on a
 * page with `VIDEO_PAGE_MARK`. The request starts only when the page will not load again for
 * cross-origin isolation (`registerIsolation`, src/isolation/register.ts), so the first visit
 * downloads the file one time. The `catch` marks the request as handled, so a failure that comes
 * before the app reads it is not lost as an unhandled rejection: the app reads the same request
 * and shows the failure. When the page will not be isolated, `failed` marks the root element
 * (`ISOLATION_FAIL_MARK`, which the app reads at its start) and throws `ISOLATION_ERROR`: a page
 * that stays not isolated reaches the app's error handler the same way, and shows the error
 * screen (#1315). */

export function voiceScript(path: string, byLanguage: Readonly<Record<string, VoiceScriptWeights>>): string {
  // The language of the root (in the hosts element, #1429) picks the host and the path, by lookup
  // in the embedded rows. This pre-paint read cannot import the app's Beff parsers and decides
  // only where the early download starts: the app re-validates the same element with
  // `Parsers.Hosts` in `pageHosts` (src/hosts.ts) before it uses any host or language, and a
  // malformed element fails there at page load.
  const hosts = `JSON.parse(document.getElementById(${JSON.stringify(HOSTS_ID)}).textContent)`;
  const fallback = `{hostKey:"voice",path:${JSON.stringify(path)}}`;
  const get = `function(){var hosts=${hosts};var w=${JSON.stringify(byLanguage)}[hosts.language]||${fallback};var u=new URL((hosts[w.hostKey]||hosts.voice)+w.path,document.baseURI).href;var net=function(){return fetch(u)};if(!window.caches)return net();return caches.open(${JSON.stringify(ASSET_CACHE)}).then(function(c){return c.match(u)}).then(function(r){return r||net()},net)}`;
  const failed = `function(){document.documentElement.setAttribute(${JSON.stringify(ISOLATION_FAIL_MARK)},"");throw new Error(${JSON.stringify(ISOLATION_ERROR)})}`;
  // `go` starts the request when the page wants it and will not load again, one time.
  return `(function(){var get=${get};var wanted=false;var ready=false;var resolve;var p=new Promise(function(r){resolve=r});p.catch(function(){});var go=function(){if(!wanted||!ready||!resolve)return;resolve(get());resolve=null};window.aulaVoice=function(){wanted=true;go();return p};if(document.documentElement.hasAttribute(${JSON.stringify(VIDEO_PAGE_MARK)}))window.aulaVoice();(${registerIsolation.toString()})(window,function(){ready=true;go()},${failed})})();`;
}
