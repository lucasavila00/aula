// The views of a video (#1260): the player (`<site>/<video>/`) and the static pages beside it, such
// as the article (`<site>/<video>/article/`, #1261). The player page and each static page show the
// same view switch in the title block, and the same fragment names one place in each view: `#c2`
// is chapter 2 (the number on its card; `c0` is the title card), and `#c2p3` is paragraph 3 of
// chapter 2. A new view is one more entry of `VIEWS`, a field of `theme.page`, and its page in
// `siteFiles`.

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

/** A place in a view: a chapter (0 is the title card) and a paragraph of it (from 1), or the
 * chapter alone (null). */
export interface Mark {
  chapter: number;
  paragraph: number | null;
}

/** The place of the fragment `hash` (`#c2p3`, `#c2`), or null for a fragment that names none. */
export function markOf(hash: string): Mark | null {
  const found = /^#c(0|[1-9]\d{0,5})(?:p([1-9]\d{0,5}))?$/.exec(hash);
  if (!found) return null;
  return { chapter: Number(found[1]), paragraph: found[2] === undefined ? null : Number(found[2]) };
}

/** The fragment of `mark` (`#c2p3`), or none for null. */
export const markHash = (mark: Mark | null): string =>
  mark === null ? "" : `#c${String(mark.chapter)}${mark.paragraph === null ? "" : `p${String(mark.paragraph)}`}`;

/** The id of the element of `mark` in a static view: `c2p3`. */
export const markId = (mark: Mark): string => markHash(mark).slice(1);

/** The URL of the view `view` of the video `video` at `mark`, from the site root: the pages have a
 * `<base href>` there. */
export const viewHref = (video: string, view: ViewName, mark: Mark | null): string =>
  `${encodeURIComponent(video)}/${VIEWS.find((one) => one.name === view)?.folder ?? ""}${markHash(mark)}`;

/** `text` with `&`, `<`, `>` and `"` escaped, for HTML. */
export const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The view switch of the video `video` with the views `views`, in the view `open`, with the links
 * at `mark`: a `nav` named "Views", with a link for each view, and `aria-current="page"` on the
 * link of the open view. Empty when the video has one view: the page then has no switch. Each link
 * has its view in `data-view`, so a page can set its fragment. */
export function viewSwitch(video: string, views: readonly ViewName[], open: ViewName, mark: Mark | null): string {
  if (views.length < 2) return "";
  const links = VIEWS.filter((view) => views.includes(view.name)).map(
    ({ name, label }) =>
      `<a href="${escapeHtml(viewHref(video, name, mark))}" data-view="${name}"${name === open ? ' aria-current="page"' : ""}>${label}</a>`,
  );
  return `<nav class="views" aria-label="Views">${links.join("")}</nav>`;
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
