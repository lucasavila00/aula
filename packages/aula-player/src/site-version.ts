// The version of a site on a static host (ADR 43). `aula build` writes it in the data of each page
// (`PageHost` of crates/aula-site). This module is the one place that reads it on the server and
// compares it with the version of the open page. It is the handler of the events of the player there
// (main.ts), and an inline script of the page's head calls it too (`versionScript` of early.ts),
// because the entry script can be the file that is missing. It imports only leaf modules, so that
// script stays small.

import { parseJson, settled } from "aula-engine/errors";

import { RELOAD_MARK } from "./isolation/register.ts";
import { siteKey } from "./site-key.ts";

/** What the version check uses of the page: the page passes `window`. */
export type VersionPage = Pick<Window, "document" | "fetch" | "location" | "sessionStorage">;

/** The site of the open page. */
export interface OpenSite {
  /** The URL of the site root. */
  root: string;
  /** The id of the data element of a page (`PAGE_DATA_ID` of aula-engine). */
  pageDataId: string;
}

/** The key of the version that the page loaded again for. */
const LOADED_FOR = "aula-loaded-for";
/** The key of a page that loaded again while its video played. */
const PLAYS = "aula-plays";
/** The time that the server has to answer. */
const ANSWER_MS = 5000;

/** The version in the data element `id` of a page, null when it has none. A page of another version
 * can have other data, so this reads no other field. */
function versionIn(
  page: Pick<ParentNode & NonElementParentNode, "getElementById">,
  id: string,
): string | null | undefined {
  const json = parseJson(page.getElementById(id)?.textContent ?? "");
  const host: unknown = json._tag === "Left" ? null : Reflect.get(Object(json.right), "host");
  const version: unknown = Reflect.get(Object(host), "version");
  return typeof version === "string" ? version : null;
}

/** The version of the page at `url` on the server, null when the server does not answer with a page
 * of a site. `no-cache` asks the server also when the browser has a copy, and changes that copy. */
async function serverVersion(page: VersionPage, id: string, url: string): Promise<string | null | undefined> {
  const answer = await settled(page.fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(ANSWER_MS) }));
  if (answer._tag === "Left" || !answer.right.ok) return null;
  const html = await settled(answer.right.text());
  if (html._tag === "Left") return null;
  const template = page.document.createElement("template");
  template.innerHTML = html.right;
  return versionIn(template.content, id);
}

/** The URL of a page with no fragment: the address that a load asks for. */
const addressOf = (url: string): string | null | undefined => url.split("#")[0];

/** Loads the page again at its URL. With `plays`, its video plays after the load. */
function loadAgain({ document, location, sessionStorage }: VersionPage, site: OpenSite, plays: boolean): void {
  const key = siteKey(site.root, PLAYS);
  if (plays) sessionStorage.setItem(key, "1");
  else sessionStorage.removeItem(key);
  document.documentElement.setAttribute(RELOAD_MARK, document.URL);
  location.reload();
}

/** Asks the server for the page at the URL of `page`, and loads it in full when the server has
 * another version of the site than the open page. True when the page loads again.
 *
 * It loads one time for each version of the server: when the page still has the old version after
 * that, it stays as it is. The video starts from its start, and it plays when
 * `plays` says that it played.
 *
 * The page works until the answer of its load comes. When the person opens another page in that time,
 * the load is for the page before it, so the page loads again at the new URL. */
export async function loadNewVersion(page: VersionPage, site: OpenSite, plays: () => boolean): Promise<boolean> {
  const { document, sessionStorage } = page;
  const url = document.URL;
  /** True when the page loads again already: at the URL that it has now. */
  const loads = (): boolean => {
    const asked = document.documentElement.getAttribute(RELOAD_MARK);
    if (asked == null) return false;
    if (addressOf(asked) !== addressOf(document.URL)) loadAgain(page, site, plays());
    return true;
  };
  if (loads()) return true;
  const server = await serverVersion(page, site.pageDataId, url);
  const open = versionIn(document, site.pageDataId);
  if (loads()) return true;
  // The person opened another page during the question: its answer counts.
  if (addressOf(document.URL) !== addressOf(url)) return loadNewVersion(page, site, plays);
  if (server == null || open == null) return false;
  const loadedFor = siteKey(site.root, LOADED_FOR);
  if (server === open) {
    sessionStorage.removeItem(loadedFor);
    return false;
  }
  if (sessionStorage.getItem(loadedFor) === server) return false;
  sessionStorage.setItem(loadedFor, server);
  loadAgain(page, site, plays());
  return true;
}

/** Whether the first video of the page plays: `loadNewVersion` loaded the page again while its video
 * played. Call it one time. */
export function startsPlaying({ sessionStorage }: Pick<Window, "sessionStorage">, root: string): boolean {
  const key = siteKey(root, PLAYS);
  const plays = sessionStorage.getItem(key) != null;
  sessionStorage.removeItem(key);
  return plays;
}
