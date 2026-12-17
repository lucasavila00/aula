// The views of a video (#1260): the player (`<site>/<video>/`) and the views beside it, such as the
// article (`<site>/<video>/article/`, #1261) and the slides (`<site>/<video>/slides/`, #1262). Each view is a route of the one app (#1281). `VIEWS`
// is the one list of them, plain data: the app makes its routes from it (aula-player's
// src/pages/router.tsx), `aula site` writes the page of each view that is on (`siteFiles`), and
// `aula web` serves those files and no other path. A view reads the loaded video, as the player
// does (#1283): no view has a data file of its own. A new view is one more entry here, its field
// of `theme.page` and its component in the app.

import type { Theme } from "@beff/aula";

import type { Video } from "./video-types.ts";

/** A field of `theme.page` that turns a view on or off. */
type PageFlag = { [K in keyof Theme["page"]]: Theme["page"][K] extends boolean ? K : never }[keyof Theme["page"]];

/** A view of a video, as data. */
export interface ViewSpec {
  /** Its name. */
  readonly name: string;
  /** The label of its link in the view switch. */
  readonly label: string;
  /** The path of its page below the folder of the video: `""` (the player) or a folder that ends
   * with `/`. */
  readonly path: string;
  /** The field of `theme.page` that turns it on; null: always on. */
  readonly flag: PageFlag | null | undefined;
}

/** The views, in the order of the switch. */
export const VIEWS = [
  { name: "video", label: "Video", path: "", flag: null },
  { name: "article", label: "Article", path: "article/", flag: "article" },
  { name: "slides", label: "Slides", path: "slides/", flag: "slides" },
] as const satisfies readonly ViewSpec[];

/** The name of a view of a video. */
export type ViewName = (typeof VIEWS)[number]["name"];

/** The label of the view `view` for display, as the caller resolved it in the language of its
 * root (#1459). Display only: no bundle, page or route names a view by its label, and the name
 * and path of a view stay the English machine ids. */
export function viewLabel(view: ViewName, label: string): string {
  return label;
}

/** The view `name`. */
export function viewOf(name: ViewName): (typeof VIEWS)[number] {
  const view = VIEWS.find((one) => one.name === name);
  if (view == null) throw new Error(`no view ${name}`);
  return view;
}

/** The views of a video with the page group `page` of its theme: the player, and each other view
 * that the theme leaves on. `aula site` writes the app page at the path of each, and the switch
 * links to each. */
export const viewsOf = (page: Theme["page"]): ViewName[] =>
  VIEWS.filter((view) => view.flag == null || page[view.flag]).map((view) => view.name);

/** The attribute of the root element of a page that plays a video: the player, the article and
 * the slides of a video, and the root of a site whose root is a video. `aula site` writes it, and
 * the script in the head of the page starts the download of the voice only on such a page. */
export const VIDEO_PAGE_MARK = "data-aula-video";

/** `text` with `&`, `<`, `>` and `"` escaped, for HTML. */
export const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The title of the page of the view `view` of a video on the site with the title `site`, which
 * the app sets as it moves: the player has the title of its video (the site's title for the
 * list, `video` null), and another view the title of the video and its label `label` (resolved by
 * the caller in the language of its root, #1459). `site-files` of the engine writes the same
 * titles in the pages of a site. */
export function viewTitle(
  site: string,
  video: Pick<Video, "title"> | null | undefined,
  view: ViewName,
  label: string,
): string {
  if (video == null) return site;
  if (view === "video") return video.title;
  return `${video.title} · ${viewLabel(view, label)}`;
}

/** The number of the chapter `index`: the number on its card, and 0 for the title card (`c0`). */
export const chapterNumber = (index: number): string => `${String(index)}.`;

/** The name of the row of the chapter `index`: its number, its start (in the player) and its
 * title. */
export const chapterLabel = (index: number, title: string, at: string | null | undefined): string =>
  [chapterNumber(index), at ?? "", title].filter((part) => part !== "").join(" ");
