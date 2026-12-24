// The head script's request for the weight file of the language's default voice. `voiceScript`
// (early.ts) bundles this module into the classic script of the page's head, which calls
// `startVoiceRequest` with `window`. It imports only leaf modules (the lazies of aula-engine, its errors, and
// src/isolation/register.ts), so the script stays small: the build gives it the names it needs of
// other packages.

import { parseJson, settled } from "aula-engine/errors";
import { Lazy } from "aula-engine/lazy";

import { ISOLATION_FAIL_MARK, type IsolationPage, registerIsolation } from "../isolation/register.ts";

/** What the build gives the head script: the names of the page's data element (`PAGE_DATA_ID` of
 * aula-engine), of the page's Cache Storage (`ASSET_CACHE`) and of the mark of a page that plays a
 * video (`VIDEO_PAGE_MARK` of aula-engine), the file name of the service worker of isolation at the
 * site root (it has the hash of the file), and the message of a page that is not cross-origin
 * isolated in each language (`app.isolationError` of the UI strings, by tag): the script throws
 * the one of the page's `lang`. */
export interface VoiceRequestConfig {
  pageDataId: string;
  cache: string;
  videoMark: string;
  isolationWorker: string;
  isolationError: Record<string, string>;
}

/** What the head script reads of the page: the page passes `window`. */
export interface VoicePage extends IsolationPage {
  readonly document: IsolationPage["document"] & {
    readonly documentElement: IsolationPage["document"]["documentElement"] & {
      readonly lang: string;
      hasAttribute(name: string): boolean;
    };
    getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
  };
  readonly caches?: Pick<CacheStorage, "open"> | null | undefined;
  fetch(url: string): Promise<Response>;
  aulaVoice?: (() => Promise<Response>) | null | undefined;
}

/** Sets `page.aulaVoice`: a lazy of the page's scope that gives the one request for the weight
 * file at the URL `weights` of the page's data element `pageDataId` (src/page-data.ts), resolved
 * against the page's base. The request is the copy in the page's Cache Storage `cache`, or a plain
 * `fetch` when the page has no Cache Storage or no copy. A page with no weights URL, or a Cache
 * Storage that fails to open or to read, rejects the request: the app shows the error.
 *
 * The lazy waits, before it starts the request, until the page will not load again for
 * cross-origin isolation (`registerIsolation`), so the first visit downloads the file one time. On a
 * page with `videoMark` the script calls it at once, but not when the speech of the video is prepared (a `cloud`
 * host, or a site with `narration`): aula-voice may never run.
 * When the page will not be isolated,
 * `failed` marks the root element (`ISOLATION_FAIL_MARK`, which the app reads at its start) and
 * throws `config.isolationError`, which reaches the app's error handler (#1315). */
export function startVoiceRequest(page: VoicePage, config: VoiceRequestConfig): void {
  // The site root when the page opens: a move to a video's URL changes `baseURI` of a root page
  // with no `<base>`, and a relative weights URL still names the same file at the site root.
  const base = page.document.baseURI;
  /** The page's lazies: the page lives as long as its scope, so the scope is never closed. */
  const lazies = Lazy.scope();
  /** The isolation gate: it opens when the page will not load again. */
  const isolated = Promise.withResolvers<void>();
  // This pre-paint read cannot import the app's Beff parsers and decides only where and whether
  // the early download starts: the app validates the same element with `Parsers.PageData` in
  // `pageData` (src/page-data.ts) before it uses it.
  const read = (): unknown => {
    const json = parseJson(page.document.getElementById(config.pageDataId)?.textContent ?? "{}");
    if (json._tag === "Left") throw json.left;
    return json.right;
  };
  const request = (): Promise<Response> => {
    const data = read();
    const weights: unknown = typeof data === "object" && data != null ? Reflect.get(data, "weights") : null;
    const at = typeof weights === "object" && weights != null && "url" in weights ? weights.url : null;
    if (typeof at !== "string" || at === "") throw new Error("the page's data has no voice weights URL");
    const url = new URL(at, base).href;
    const net = (): Promise<Response> => page.fetch(url);
    if (page.caches == null) return net();
    return page.caches
      .open(config.cache)
      .then((cache) => cache.match(url))
      .then((kept) => kept ?? net());
  };
  page.aulaVoice = lazies.async(async () => {
    await isolated.promise;
    return request();
  });
  // Marks the request handled before the app reads it: the app awaits the same promise and shows the failure.
  const host: unknown = Reflect.get(Object(read()), "host");
  const narrated = Reflect.get(Object(host), "kind") === "cloud" || Reflect.get(Object(host), "narration") != null;
  if (page.document.documentElement.hasAttribute(config.videoMark) && !narrated) void settled(page.aulaVoice());
  registerIsolation(page, config.isolationWorker, isolated.resolve, () => {
    page.document.documentElement.setAttribute(ISOLATION_FAIL_MARK, "");
    const messages = config.isolationError;
    throw new Error(messages[page.document.documentElement.lang] ?? messages["en"]);
  });
}
