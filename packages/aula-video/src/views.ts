// The views of a video (#1260): the player (`<site>/<video>/`) and the views beside it, such as the
// article (`<site>/<video>/article/`, #1261) and the slides (`<site>/<video>/slides/`, #1262). Each view is a route of the one app (#1281). `VIEWS`
// is the one list of them, plain data: the app makes its routes from it (aula-app's
// src/pages/router.ts), `aula site` writes the page of each view that is on (`siteFiles`), and
// `aula web` serves those files and no other path. A view reads the loaded video, as the player
// does (#1283): no view has a data file of its own. A new view is one more entry here, its field
// of `theme.page` and its component in the app.

import type { Theme } from "@beff/aula-core";

import { pageTitle } from "./site.ts";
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
 * root (#1459: the English label of `VIEWS` by default). Display only: no bundle, page or route
 * names a view by its label, and the name and path of a view stay the English machine ids. */
export function viewLabel(view: ViewName, label: string = viewOf(view).label): string {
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

/** The path of the view `view` of the video `video`, from the site root. */
export const viewHref = (video: string, view: ViewName): string => `${encodeURIComponent(video)}/${viewOf(view).path}`;

/** A page of the app on a site: its path from the site root, and the video and the view that it
 * shows. */
export interface AppPage {
  path: string;
  video: string | null | undefined;
  view: ViewName;
}

/** The pages of the app on a site with the videos `videos`: the root (the list, which shows the
 * player), then each view of each video. `aula site` writes the app page at each of these paths
 * and at no other, `aula web` serves the same files, and the router of the app shows each one's
 * view. */
export const appPages = (videos: readonly Pick<Video, "id" | "views">[]): AppPage[] => [
  { path: "", video: null, view: "video" },
  ...videos.flatMap((video) => video.views.map((view) => ({ path: viewHref(video.id, view), video: video.id, view }))),
];

/** `text` with `&`, `<`, `>` and `"` escaped, for HTML. */
export const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The URL of the Markdown file of the video `video`, relative to the route `from` (the site
 * root when `from` is null, or its video is null): from the player of the same video it is
 * `index.md`, from its article `../index.md`. It resolves from every route without a `<base>`
 * to lean on: the root page has none, and after a move in the app a page with none has the URL
 * of its route as its base. A caller that knows the site root (the app, from its router's
 * basepath) prefixes the form from the root, as the view links do. The file is written when its
 * theme leaves the article on. The view switch has a link to it, the `MD` segment (#1263), when
 * the video has its article: it is not a view. */
export const markdownHref = (
  video: string,
  from: Pick<AppPage, "video" | "view"> | null | undefined = null,
): string => {
  const target = [encodeURIComponent(video), "index.md"];
  if (from == null || from.video == null) return target.join("/");
  const here = [
    encodeURIComponent(from.video),
    ...viewOf(from.view)
      .path.split("/")
      .filter((part) => part !== ""),
  ];
  let common = 0;
  while (common < here.length && common < target.length && here[common] === target[common]) common += 1;
  const parts: string[] = [];
  for (let at = common; at < here.length; at += 1) parts.push("..");
  parts.push(...target.slice(common));
  return parts.join("/");
};

/** The title of the page of the view `view` of a video on the site with the title `site`: the
 * player has the title of its video (`pageTitle`; the site's title for the list, `video` null),
 * and another view the title of the video and its label `label` (resolved by the caller in the
 * language of its root, #1459; the English label of the view by default). */
export function viewTitle(
  site: string,
  video: Pick<Video, "title"> | null | undefined,
  view: ViewName,
  label: string = viewOf(view).label,
): string {
  if (view === "video" || video == null) return pageTitle(site, video);
  return `${video.title} · ${viewLabel(view, label)}`;
}

/** The number of the chapter `index`: the number on its card, and 0 for the title card (`c0`). */
export const chapterNumber = (index: number): string => `${String(index)}.`;

/** The name of the row of the chapter `index`: its number, its start (in the player) and its
 * title. */
export const chapterLabel = (index: number, title: string, at: string | null | undefined): string =>
  [chapterNumber(index), at ?? "", title].filter((part) => part !== "").join(" ");

/** Formats the place of a video in a list ("Video 3 of 5"), as the caller resolved it in the
 * language of its root (#1459); the English form by default. */
export type PlaceLabel = (place: string, total: string) => string;

/** Formats the label of the next video's link ("Next: 4. Its title"), as the caller resolved it
 * in the language of its root (#1459); the English form by default. */
export type NextLabel = (position: string, title: string) => string;

/** The title block of the video at `index` of `videos`: its title ("3. Its title"; a list of one
 * video has no number), and its sections and its place (`place`, #1459). */
export function titleOf(
  videos: readonly Video[],
  index: number,
  place: PlaceLabel = (at, total) => `Video ${at} of ${total}`,
): { title: string; meta: string } {
  const video = videos[index];
  if (video == null) return { title: "", meta: "" };
  const many = videos.length > 1;
  const at = String(index + 1);
  const meta = video.sections.map((section) => section.title);
  if (many) meta.push(place(at, String(videos.length)));
  return { title: many ? `${at}. ${video.title}` : video.title, meta: meta.join(" · ") };
}

/** The video after the one at `index` of `videos`, with the label of its link (`label`, #1459),
 * or null for the last one. */
export function nextOf(
  videos: readonly Video[],
  index: number,
  label: NextLabel = (position, title) => `Next: ${position}. ${title}`,
): { video: Video; label: string } | null | undefined {
  const video = index < 0 ? undefined : videos[index + 1];
  return video == null ? null : { video, label: label(String(index + 2), video.title) };
}
