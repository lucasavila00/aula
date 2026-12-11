// The views of a video (#1260): the player (`<site>/<video>/`) and the views beside it, such as the
// article (`<site>/<video>/article/`, #1261). Each view is a route of the one app (#1281), with the
// same view switch in the title block. A new view is one more entry of `VIEWS`, a field of
// `theme.page`, its route in the app and its page in `siteFiles`.

import type { Theme } from "@beff/aula-core";

import { pageTitle } from "./site.ts";
import type { Video } from "./video-types.ts";

/** The name of a view of a video. */
export type ViewName = "video" | "article";

/** The views, in the order of the switch: the name of each, its label, and its folder below the
 * folder of the video. */
export const VIEWS: readonly { name: ViewName; label: string; folder: string }[] = [
  { name: "video", label: "Video", folder: "" },
  { name: "article", label: "Article", folder: "article/" },
];

/** The views of a video with the page group `page` of its theme: the player, and each other view
 * that the theme leaves on. `aula site` writes the app page at the path of each, and the switch
 * links to each. */
export const viewsOf = (page: Theme["page"]): ViewName[] => ["video", ...(page.article ? (["article"] as const) : [])];

/** The URL of the view `view` of the video `video`, from the site root: the pages have a
 * `<base href>` there. */
export const viewHref = (video: string, view: ViewName): string =>
  `${encodeURIComponent(video)}/${VIEWS.find((one) => one.name === view)?.folder ?? ""}`;

/** `text` with `&`, `<`, `>` and `"` escaped, for HTML. */
export const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The URL of the Markdown file of the video `video`, from the site root: the pages have a
 * `<base href>` there. The file is written when its theme leaves the article on. The view switch
 * has a link to it, the `MD` segment (#1263), when the video has its article: it is not a view. */
export const markdownHref = (video: string): string => `${encodeURIComponent(video)}/index.md`;

/** The title of the page of the view `view` of a video on the site with the title `site`: the
 * player has the title of its video (`pageTitle`; the site's title for the list, `video` null),
 * and another view the title of the video and the label of the view ("Start Here · Article"). */
export function viewTitle(site: string, video: Pick<Video, "title"> | null, view: ViewName): string {
  if (view === "video" || video === null) return pageTitle(site, video);
  return `${video.title} · ${VIEWS.find((one) => one.name === view)?.label ?? ""}`;
}

/** The number of the chapter `index`: the number on its card, and 0 for the title card (`c0`). */
export const chapterNumber = (index: number): string => `${String(index)}.`;

/** The name of the row of the chapter `index`: its number, its start (in the player) and its
 * title. */
export const chapterLabel = (index: number, title: string, at: string | null): string =>
  [chapterNumber(index), at ?? "", title].filter((part) => part !== "").join(" ");

/** The title block of the video at `index` of `videos`: its title ("3. Its title"; a list of one
 * video has no number), and its sections and its place ("Video 3 of 5"). */
export function titleOf(videos: readonly Video[], index: number): { title: string; meta: string } {
  const video = videos[index];
  if (video === undefined) return { title: "", meta: "" };
  const many = videos.length > 1;
  const place = String(index + 1);
  const meta = video.sections.map((section) => section.title);
  if (many) meta.push(`Video ${place} of ${String(videos.length)}`);
  return { title: many ? `${place}. ${video.title}` : video.title, meta: meta.join(" · ") };
}

/** The video after the one at `index` of `videos`, with the label of its link ("Next: 4. Its
 * title"), or null for the last one. */
export function nextOf(videos: readonly Video[], index: number): { video: Video; label: string } | null {
  const video = index < 0 ? undefined : videos[index + 1];
  return video === undefined ? null : { video, label: `Next: ${String(index + 2)}. ${video.title}` };
}
