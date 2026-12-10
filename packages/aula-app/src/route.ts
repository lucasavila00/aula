// The URL of each video, in a site (`aula site`, #904) and in `aula web`: the site root is the
// list, and `<root>/<video>/` is a video, where `<video>` is the name of the project. The site has
// a page for each video, with a `<base href>` at the site root, in `aula site` and in `aula web`
// (ADR 04). The page reads the video name from its path, and a click on a video puts the URL of
// that video in the browser's history.
//
// The fragment of the URL is a place in the video (#1260): `#c2p3` is paragraph 3 of chapter 2
// (`markOf` of @beff/aula-video). The player opens paused there, and a new fragment is a seek. The
// player never writes the fragment: the links of the view switch carry the place.

import { type Mark, markOf } from "@beff/aula-video";

/** The URL of the page, in the history of the browser. */
export interface Router {
  /** The name of the video in the URL of the page, or null for the list. */
  current(): string | null;
  /** Puts the URL of video `name` in the history, when the page is not at it. */
  push(name: string): void;
  /** Calls `changed` after each move back or forward in the history. */
  changed(changed: () => void): void;
  /** The place of the fragment of the URL of the page, or null when it names none. */
  mark(): Mark | null;
  /** Calls `marked` after each change of the fragment: a link to a place, back or forward. */
  marked(marked: () => void): void;
}

/** The video of `url` on the site at `root`: the one folder of its path below the root (with an
 * optional `index.html`), or null. */
export function videoOf(root: URL, url: URL): string | null {
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return null;
  const parts = url.pathname.slice(root.pathname.length).split("/");
  if (parts.at(-1) === "index.html" || parts.at(-1) === "") parts.pop();
  if (parts.length !== 1 || parts[0] === undefined || parts[0] === "") return null;
  return decode(parts[0]);
}

/** `part` of a path with its `%XX` escapes decoded as UTF-8. A path of a URL is ASCII. A wrong
 * sequence gives U+FFFD, as no video has: it does not throw, as `decodeURIComponent` does. */
const decode = (part: string): string =>
  new TextDecoder().decode(
    Uint8Array.from(part.matchAll(/%([0-9a-f]{2})|./gisu), ([all, hex]) =>
      hex === undefined ? all.charCodeAt(0) : Number.parseInt(hex, 16),
    ),
  );

/** The URL of video `name` on the site at `root`. */
const videoUrl = (root: URL, name: string): URL => new URL(`${encodeURIComponent(name)}/`, root);

/** The browser globals of the router: the entry file passes `window`. */
export interface RouterPlatform {
  location: { href: string };
  history: { pushState(data: unknown, unused: string, url: string): void };
  addEventListener(type: "popstate" | "hashchange", listener: () => void): void;
}

/** The router of a site page at the site root `root` (`siteRoot`). */
export function siteRouter(platform: RouterPlatform, root: URL): Router {
  const here = (): URL => new URL(platform.location.href);
  return {
    current: () => videoOf(root, here()),
    push: (name) => {
      if (videoOf(root, here()) === name) return;
      platform.history.pushState(null, "", videoUrl(root, name).href);
    },
    changed: (changed) => {
      platform.addEventListener("popstate", changed);
    },
    mark: () => markOf(here().hash),
    marked: (marked) => {
      platform.addEventListener("hashchange", marked);
    },
  };
}

/** The site root of a page, from its base URL when it opens: a video page has a `<base href>` at
 * the root, and the root page is the root. Take it before the URL changes: the downloads of the
 * page resolve against it, because the URL in the history can be a video's. */
export const siteRoot = (document: { baseURI: string }): URL => new URL("./", document.baseURI);
