// The URL of each view of each video, in a site (`aula site`, #904) and in `aula web`: the site
// root is the list, `<root>/<video>/` is the player of a video, and `<root>/<video>/article/` its
// article (#1261). The site has a page at each of these paths, with a `<base href>` at the site
// root (ADR 04). The page is one app (#1281): the router of src/pages/router.ts reads the URL, and
// a move between the videos and the views puts a new URL in the browser's history with no load.
// The app reads the place of the URL through `Router`.

import type { ViewName } from "@beff/aula-video";

/** The place of a URL: its video (null: the list), its view, and its fragment, with no `#`
 * ("": none). */
export interface Place {
  video: string | null | undefined;
  view: ViewName;
  hash: string;
}

/** The URL of the page, in the history of the browser. */
export interface Router {
  /** The place of the URL of the page. */
  current(): Place;
  /** Puts the URL of the player of video `name` in the history, when the page is not at it. */
  push(name: string): void;
  /** Replaces the URL with the slide `id` of the slides of video `video`: the fragment follows
   * the slide, with no new entry in the history, so Back leaves the slides. */
  slide(video: string, id: string): void;
  /** Calls `changed` after each change of the URL: a link, back or forward. */
  changed(changed: () => void): void;
}

/** The site root of a page, from its base URL when it opens: a page of a video has a `<base href>`
 * at the root, and the root page is the root. Take it before the URL changes: the downloads of the
 * page resolve against it, because the URL in the history can be a video's. */
export const siteRoot = (document: { baseURI: string }): URL => new URL("./", document.baseURI);
