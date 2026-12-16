// The head script's request for aula-voice's weight file. `voiceScript` (early.ts) bundles this
// module into the classic script of the page's head, which calls `startVoiceRequest` with
// `window`. It imports only leaf modules (the lazies of aula-engine, src/isolation/register.ts),
// so the script stays small: the build gives it the names it needs of other packages.

import { Lazy } from "aula-engine/lazy";

import { ISOLATION_ERROR, ISOLATION_FAIL_MARK, type IsolationPage, registerIsolation } from "../isolation/register.ts";

/** The weight file of one narration language for the early download: its path in the cache
 * (`<sha256>/<file>`) and the `Hosts` field of its host. The build makes one row per language
 * whose pin differs from the default language's (`VOICE_HOST_FIELDS` of `aula-voice`
 * names the field): the script embeds the rows as data and looks the page's language up in them,
 * with the default language's file, on `voice`, as the fallback for every other tag. */
export interface VoiceScriptWeights {
  path: string;
  hostKey: string;
}

/** What the build gives the head script: the weight file at `path` (`<sha256>/<file>`) on the
 * voice host, the rows `byLanguage`, and the names of the hosts element (`HOSTS_ID` of
 * aula-voice), of the page's Cache Storage (`ASSET_CACHE`) and of the mark of a page that plays a
 * video (`VIDEO_PAGE_MARK` of aula-site). */
export interface VoiceRequestConfig {
  path: string;
  byLanguage: Readonly<Record<string, VoiceScriptWeights>>;
  hostsId: string;
  cache: string;
  videoMark: string;
}

/** What the head script reads of the page: the page passes `window`. */
export interface VoicePage extends IsolationPage {
  readonly document: IsolationPage["document"] & {
    readonly documentElement: IsolationPage["document"]["documentElement"] & {
      hasAttribute(name: string): boolean;
    };
    getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
  };
  readonly caches?: Pick<CacheStorage, "open"> | null | undefined;
  fetch(url: string): Promise<Response>;
  aulaVoice?: (() => Promise<Response>) | null | undefined;
}

/** Sets `page.aulaVoice`: a lazy of the page's scope that gives the one request for the weight
 * file at `path` on the voice host, or at the path of the page language's row of `byLanguage`, on
 * that row's host field. The hosts are in the element `hostsId` (src/hosts.ts), and resolve
 * against the page's base. The request is the copy in the page's Cache Storage `cache`, or a plain
 * `fetch` when there is none.
 *
 * The lazy waits, before it starts the request, until the page will not load again for
 * cross-origin isolation (`registerIsolation`), so the first visit downloads the file one time. On a
 * page with `videoMark` the script calls it at once. When the page will not be isolated,
 * `failed` marks the root element (`ISOLATION_FAIL_MARK`, which the app reads at its start) and
 * throws `ISOLATION_ERROR`, which reaches the app's error handler (#1315). */
export function startVoiceRequest(page: VoicePage, config: VoiceRequestConfig): void {
  const { path, byLanguage } = config;
  /** The page's lazies: the page lives as long as its scope, so the scope is never closed. */
  const lazies = Lazy.scope();
  /** The isolation gate: it opens when the page will not load again. */
  const isolated = Promise.withResolvers<void>();
  const request = (): Promise<Response> => {
    // This pre-paint read cannot import the app's Beff parsers and decides only where the early
    // download starts: the app validates the same element with `Parsers.Hosts` in `pageHosts`
    // (src/hosts.ts) before it uses any host or language.
    const hosts: Record<string, string> = JSON.parse(page.document.getElementById(config.hostsId)?.textContent ?? "{}");
    const weights = byLanguage[hosts["language"] ?? ""] ?? { hostKey: "voice", path };
    const url = new URL((hosts[weights.hostKey] || hosts["voice"] || "") + weights.path, page.document.baseURI).href;
    const net = (): Promise<Response> => page.fetch(url);
    if (page.caches == null) return net();
    return (
      page.caches
        .open(config.cache)
        .then((cache) => cache.match(url))
        // oxlint-disable-next-line aula/no-catch -- a Cache Storage that fails to open or to read is a plain fetch: the file is still pinned by its SHA-256
        .then((kept) => kept ?? net(), net)
    );
  };
  page.aulaVoice = lazies.async(async () => {
    await isolated.promise;
    return request();
  });
  // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- marks the request handled before the app reads it: the app awaits the same promise and shows the failure
  if (page.document.documentElement.hasAttribute(config.videoMark)) page.aulaVoice().catch(() => undefined);
  registerIsolation(page, isolated.resolve, () => {
    page.document.documentElement.setAttribute(ISOLATION_FAIL_MARK, "");
    throw new Error(ISOLATION_ERROR);
  });
}
