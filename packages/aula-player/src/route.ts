// The URL of each view of each video, in a site (`aula build`, #904): the site
// root is the list, `<root>/<video>/` is the player of a video, and `<root>/<video>/article/` its
// article (#1261). The site has a page at each of these paths, with a `<base href>` at the site
// root (ADR 04). The page is one app (#1281): the router of src/pages/router.tsx reads the URL, and
// a move between the videos and the views puts a new URL in the browser's history with no load.
// The app reads the place of the URL through `Router`.

import { type ViewName, VIEWS } from "aula-engine";

import type { Paragraph } from "aula-contract";

/** The place of a URL: its video (null: the list) and its view. */
export interface Place {
  video: string | null | undefined;
  view: ViewName;
}

/** The place at the path `pathname` of the site whose root is at the path `root`. `<path>/index.html` is the page
 * `<path>/`. A path with no view is an error: the site has no page there. */
export function placeAt(pathname: string, root: string): Place {
  const [video, ...folders] = pathname
    .slice(root.length)
    .replace(/index\.html$/, "")
    .split("/");
  const view = VIEWS.find(({ path }) => path === folders.join("/"));
  if (view == null) throw new Error(`the page has no view at ${pathname}`);
  return { video: video == null || video === "" ? null : decodeURIComponent(video), view: view.name };
}

/** The place where the first video starts: `chapterNumber` and `paragraph` of the query `search` of the URL of the
 * page. The host writes them (docs/contracts/build-play.md). The page reads them one time, when it opens, and
 * nothing in the page writes them. Null: at 0:00. */
export function startOf(search: string): Paragraph | null | undefined {
  const query = new URLSearchParams(search);
  const chapterNumber = Number(query.get("chapterNumber") ?? Number.NaN);
  return chapterNumber >= 0 ? { chapterNumber, number: Number(query.get("paragraph")) } : null;
}

/** The URL of the page, in the history of the browser. */
export interface Router {
  /** The place of the URL of the page. */
  current(): Place;
  /** Puts the URL of the player of video `name` in the history, when the page is not at it. With `frame`, the page is that of
   * a host: `frame` is the URL of its page with this video, and it takes the place of the URL of another video, because the
   * web app adds the entry of the history. */
  push(name: string, frame?: string | null | undefined): void;
  /** Calls `changed` after each change of the URL: a link, back or forward. */
  changed(changed: () => void): void;
}

/** The site root of a page, from its base URL when it opens: a page of a video has a `<base href>`
 * at the root, and the root page is the root. Take it before the URL changes: the downloads of the
 * page resolve against it, because the URL in the history can be a video's. */
export const siteRoot = (document: { baseURI: string }): URL => new URL("./", document.baseURI);
