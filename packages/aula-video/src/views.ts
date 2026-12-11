// The views of a video (#1260): the player (`<site>/<video>/`) and the static pages beside it, such
// as the article (`<site>/<video>/article/`, #1261). The player page and each static page show the
// same view switch in the title block. A new view is one more entry of `VIEWS`, a field of
// `theme.page`, and its page in `siteFiles`.

import type { Theme } from "@beff/aula-core";

import type { Video } from "./video-types.ts";

/** The name of a view of a video. */
export type ViewName = "video" | "article";

/** The views, in the order of the switch: the name of each, its label, and its folder below the
 * folder of the video. */
export const VIEWS: readonly { name: ViewName; label: string; folder: string }[] = [
  { name: "video", label: "Video", folder: "" },
  { name: "article", label: "Article", folder: "article/" },
];

/** The views of a video with the page group `page` of its theme: the player, and each static view
 * that the theme leaves on. `aula site` writes a page for each, and the switch links to each. */
export const viewsOf = (page: Theme["page"]): ViewName[] => ["video", ...(page.article ? (["article"] as const) : [])];

/** The URL of the view `view` of the video `video`, from the site root: the pages have a
 * `<base href>` there. */
export const viewHref = (video: string, view: ViewName): string =>
  `${encodeURIComponent(video)}/${VIEWS.find((one) => one.name === view)?.folder ?? ""}`;

/** `text` with `&`, `<`, `>` and `"` escaped, for HTML. */
export const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The URL of the Markdown file of the video `video`, from the site root: the pages have a
 * `<base href>` there. The file is written when its theme leaves the article on. */
export const markdownHref = (video: string): string => `${encodeURIComponent(video)}/index.md`;

/** The Markdown segment of the view switch of a video (#1263): a plain link inside the switch,
 * labelled `MD`, opening its Markdown file in the browser as text. It is not a view: it is not in
 * `VIEWS` and has no `aria-current`. Empty when the video has no article, and so no Markdown file. */
export function markdownLink(video: string, views: readonly ViewName[]): string {
  return views.includes("article") ? `<a class="markdown" href="${escapeHtml(markdownHref(video))}">MD</a>` : "";
}

/** The view switch of the video `video` with the views `views`, in the view `open`: a `nav` named
 * "Views", with a link for each view, `aria-current="page"` on the link of the open view, and,
 * when the video has its article, the `MD` segment (`markdownLink`) after them. Empty when the
 * video has one view: the page then has no switch. */
export function viewSwitch(video: string, views: readonly ViewName[], open: ViewName): string {
  if (views.length < 2) return "";
  const links = VIEWS.filter((view) => views.includes(view.name)).map(
    ({ name, label }) =>
      `<a href="${escapeHtml(viewHref(video, name))}"${name === open ? ' aria-current="page"' : ""}>${label}</a>`,
  );
  return `<nav class="views" aria-label="Views">${links.join("")}${markdownLink(video, views)}</nav>`;
}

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
