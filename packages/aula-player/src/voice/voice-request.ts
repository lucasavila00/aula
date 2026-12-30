// The head script's request for the weight file of the live voice. `voiceScript`
// (early.ts) bundles this module into the classic script of the page's head, which calls
// `startVoiceRequest` with `window`. It imports only leaf modules (the lazies of aula-engine and its errors), so the
// script stays small: the build gives it the names it needs of
// other packages.

import { parseJson, settled } from "aula-contract/either";
import { Lazy } from "aula-engine/lazy";

/** What the build gives the head script: the names of the page's data element (`PAGE_DATA_ID` of
 * aula-engine), of the page's Cache Storage (`ASSET_CACHE`) and of the mark of a page that plays a
 * video (`VIDEO_PAGE_MARK` of aula-engine). */
export interface VoiceRequestConfig {
  pageDataId: string;
  cache: string;
  videoMark: string;
}

/** What the head script reads of the page: the page passes `window`. */
export interface VoicePage {
  readonly document: {
    readonly baseURI: string;
    readonly documentElement: { hasAttribute(name: string): boolean };
    getElementById(id: string): { readonly textContent: string | null | undefined } | null | undefined;
  };
  readonly caches?: Pick<CacheStorage, "open"> | null | undefined;
  fetch(url: string): Promise<Response>;
  aulaVoice?: (() => Promise<Response>) | null | undefined;
}

/** Sets `page.aulaVoice`: a lazy of the page's scope that gives the one request for the weight
 * file at the URL of the page's data element `pageDataId` (src/page-data.ts), resolved
 * against the page's base. The request is the copy in the page's Cache Storage `cache`, or a plain
 * `fetch` when the page has no Cache Storage or no copy. A page with no weights URL, or a Cache
 * Storage that fails to open or to read, rejects the request: the app shows the error. On a
 * page with `videoMark` the script calls it at once. */
export function startVoiceRequest(page: VoicePage, config: VoiceRequestConfig): void {
  // The site root when the page opens: a move to a video's URL changes `baseURI` of a root page
  // with no `<base>`, and a relative weights URL still names the same file at the site root.
  const base = page.document.baseURI;
  /** The page's lazies: the page lives as long as its scope, so the scope is never closed. */
  const lazies = Lazy.scope();
  // This pre-paint read cannot import the app's Beff parsers and decides only where and whether
  // the early download starts: the app validates the same element with `Parsers.PageData` in
  // `pageData` (src/page-data.ts) before it uses it.
  page.aulaVoice = lazies.async(async () => {
    const json = parseJson(page.document.getElementById(config.pageDataId)?.textContent ?? "{}");
    if (json._tag === "Left") throw json.left;
    const at: unknown = Reflect.get(Object(Reflect.get(Object(json.right), "live")), "url");
    if (typeof at !== "string" || at === "") throw new Error("the page's data has no voice weights URL");
    const url = new URL(at, base).href;
    const kept = page.caches == null ? null : await (await page.caches.open(config.cache)).match(url);
    return kept ?? page.fetch(url);
  });
  // Marks the request handled before the app reads it: the app awaits the same promise and shows the failure.
  if (page.document.documentElement.hasAttribute(config.videoMark)) void settled(page.aulaVoice());
}
