// The version of a site on a static host (ADR 43). `aula build` writes it in the data of each page
// (`PageDataHost` of aula-project). This module is the one place that reads it on the server and
// compares it with the version of the open page. It is the handler of the events of the player there
// (main.ts), and an inline script of the page's head calls it too (`versionScript` of early.ts),
// because the entry script can be the file that is missing. It imports only leaf modules, so that
// script stays small.

import { parseJson, settled } from "aula-engine/errors";

import { RELOAD_MARK } from "./isolation/register.ts";
import type { Moment } from "./player-events.ts";
import { siteKey } from "./site-key.ts";

/** What the version check uses of the page: the page passes `window`. */
export type VersionPage = Pick<Window, "document" | "fetch" | "history" | "location" | "sessionStorage">;

/** The site of the open page. */
export interface OpenSite {
  /** The URL of the site root. */
  root: string;
  /** The id of the data element of a page (`PAGE_DATA_ID` of aula-engine). */
  pageDataId: string;
}

/** The key of the version that the page loaded again for. */
const LOADED_FOR = "aula-loaded-for";
/** The key of a page that loaded again while the video was paused. */
const PAUSED = "aula-paused";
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

/** Asks the server for the page at the URL of `page`, and loads it in full when the server has
 * another version of the site than the open page. True when the page loads again.
 *
 * It loads one time for each version of the server: when the page still has the old version after
 * that, it stays as it is. The URL keeps `moment` (`?t=<seconds>`); with no moment it stays. */
export async function loadNewVersion(
  page: VersionPage,
  site: OpenSite,
  moment: () => Moment | null | undefined,
): Promise<boolean> {
  const { document, sessionStorage } = page;
  const url = document.URL;
  const server = await serverVersion(page, site.pageDataId, url);
  const open = versionIn(document, site.pageDataId);
  if (document.documentElement.hasAttribute(RELOAD_MARK)) return true;
  // The person opened another page during the question: its answer counts.
  if (document.URL.split("#")[0] !== url.split("#")[0]) return loadNewVersion(page, site, moment);
  if (server == null || open == null) return false;
  const loadedFor = siteKey(site.root, LOADED_FOR);
  if (server === open) {
    sessionStorage.removeItem(loadedFor);
    return false;
  }
  if (sessionStorage.getItem(loadedFor) === server) return false;
  sessionStorage.setItem(loadedFor, server);
  const at = moment();
  if (at != null) {
    const next = new URL(document.URL);
    next.searchParams.set("t", at.seconds.toFixed(1));
    if (!at.plays) sessionStorage.setItem(siteKey(site.root, PAUSED), "1");
    page.history.replaceState(page.history.state, "", next);
  }
  document.documentElement.setAttribute(RELOAD_MARK, "");
  page.location.reload();
  return true;
}

/** The moment where the page starts: the time of its URL (`?t=<seconds>`), which plays, but not when
 * `loadNewVersion` loaded a paused video again. Null with no time. Call it one time. */
export function startMoment(
  page: Pick<Window, "document" | "sessionStorage">,
  root: string,
): Moment | null | undefined {
  const key = siteKey(root, PAUSED);
  const paused = page.sessionStorage.getItem(key) != null;
  page.sessionStorage.removeItem(key);
  const asked = new URL(page.document.URL).searchParams.get("t");
  if (asked == null || !/^[0-9]+(?:\.[0-9]+)?$/.test(asked)) return null;
  return { seconds: Number(asked), plays: !paused };
}
