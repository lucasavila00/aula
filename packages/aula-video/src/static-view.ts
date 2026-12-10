// The page of a static view of a video (#1260): the chrome that the article (#1261) and the later
// views share. `aula site` writes it as plain HTML, and `aula web` serves the same bytes. It needs no
// engine and no narrator, so it shows at once.
//
// The page is the player page with the view in the place of the player: the same side column from
// the same functions (side.ts) and the same style sheet (app.css). Only its panel differs: the list
// of the chapters, each row a link to its place in the view, in the place of the tabs. Two small
// scripts: one in the head sets the mode and the accent of the page before it paints (the mode of
// the theme, else the kept Appearance of the player, else the mode of the browser), and one at the
// end makes the series button open the list of videos.

import type { Theme } from "@beff/aula-core";

import type { Video } from "./video-types.ts";
import { chapterLabel, chapterRowHtml, titleBlockHtml, videoRowsHtml, videosPanelHtml } from "./side.ts";
import { escapeHtml, titleOf, type ViewName, viewHref, VIEWS, viewSwitch } from "./views.ts";

/** The key of the player's Appearance setting in `localStorage`: `{ "mode": "dark" }` (#1214). */
export const MODE_KEY = "aula.mode";

/** A static view of the video at `index` of `videos`. */
export interface StaticView {
  videos: readonly Video[];
  index: number;
  view: ViewName;
  /** The title of the site: the heading of the list of videos. */
  site: string;
  /** The title of each chapter, the title card (0) first. */
  chapters: readonly string[];
  /** The mode and the page group of the theme of the video. */
  mode: Theme["mode"];
  page: Theme["page"];
  /** The `href` of each style sheet of the player page, from the site root. */
  styles: readonly string[];
  /** The `<base href>` of the page: the site root. */
  base: string;
  /** The HTML of the view: its elements of each place have the ids `c<n>` and `c<n>p<m>`. */
  content: string;
}

/** `value` as JSON inside a `<script>`: no `<` closes the element. */
const scriptJson = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c");

/** The look of a static page: the mode and the page colours of the theme of its video. */
export interface Look {
  mode: Theme["mode"];
  accent: Theme["page"]["accent"];
}

/** Sets the mode and the accent of the page on `root` (`data-mode`, `--aula-accent`): the mode of
 * `look`, else the kept Appearance of the player in `kept` (the value of `MODE_KEY`), else the
 * mode of the browser (`dark`: it prefers dark). The page runs it before it paints: it uses only
 * its arguments. */
export function applyLook(
  look: Look,
  kept: string | null,
  dark: boolean,
  root: { dataset: Record<string, string | undefined>; style: { setProperty(name: string, value: string): void } },
): void {
  let mode = look.mode;
  if (mode === "viewer") {
    // The player keeps `{"mode":"dark"}`.
    const chosen = /^\{"mode":"(light|dark)"\}$/.exec(kept ?? "")?.[1];
    mode = chosen === "light" || chosen === "dark" ? chosen : dark ? "dark" : "light";
  }
  root.dataset["mode"] = mode;
  root.style.setProperty("--aula-accent", look.accent[mode]);
}

/** The script that runs `applyLook` with `look` when the page loads. */
const lookScript = (look: Look): string =>
  `(${applyLook.toString()})(${scriptJson(look)}, localStorage.getItem(${scriptJson(MODE_KEY)}), matchMedia("(prefers-color-scheme: dark)").matches, document.documentElement);`;

/** A part of the page, as `wireSeries` uses it. */
interface Part {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  toggleAttribute(name: string, force: boolean): boolean;
  addEventListener(type: "click", listener: () => void): void;
}

/** Makes the series button of the page `root` work as in the player: a click opens the list of
 * videos in the place of the list of the chapters, and a second click closes it. The page runs it
 * at its end: it uses only its argument. */
export function wireSeries(root: { querySelector(selector: string): Part | null }): void {
  const button = root.querySelector(".series");
  const videos = root.querySelector("#panel-videos");
  const chapters = root.querySelector("#panel-chapters");
  if (button === null || videos === null || chapters === null) return;
  button.addEventListener("click", () => {
    const open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    videos.toggleAttribute("hidden", !open);
    chapters.toggleAttribute("hidden", open);
  });
}

/** The side column of a static view, from the parts of the player page: the title block (the
 * series button, the title, the view switch), the list of the chapters (the rows of the player,
 * with no times, each a link to its place in the view), and the list of videos (each row a link to
 * the same view of the video, else to its player). */
function side(page: StaticView, video: Video): string {
  const { title, meta } = titleOf(page.videos, page.index);
  const block = titleBlockHtml({
    meta,
    title,
    many: page.videos.length > 1,
    heading: "p",
    views: viewSwitch(video.id, video.views, page.view),
  });
  const rows = page.chapters.map((chapter, at) => {
    const href = `${viewHref(video.id, page.view)}#c${String(at)}`;
    return `<li><a class="row" href="${escapeHtml(href)}" aria-label="${escapeHtml(chapterLabel(at, chapter, null))}">${chapterRowHtml(at, chapter, null)}</a></li>`;
  });
  const chapters = `<div class="panel" id="panel-chapters" tabindex="0"><ol class="chapters" aria-label="Chapters">${rows.join("")}</ol></div>`;
  const videos = videosPanelHtml(
    page.site,
    videoRowsHtml(page.videos, video.id, (one) =>
      viewHref(one.id, one.views.includes(page.view) ? page.view : "video"),
    ),
  );
  return `<aside class="side">${block}${chapters}${videos}</aside>`;
}

/** The HTML of the page of a static view. */
export function staticViewPage(page: StaticView): string {
  const video = page.videos[page.index];
  if (video === undefined) throw new Error(`a static view of no video: ${String(page.index)}`);
  const label = VIEWS.find((view) => view.name === page.view)?.label ?? "";
  const styles = page.styles.map((href) => `\n    <link rel="stylesheet" href="${escapeHtml(href)}" />`).join("");
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <base href="${escapeHtml(page.base)}" />
    <title>${escapeHtml(`${video.title} · ${label}`)}</title>
    <link rel="icon" href="data:," />${styles}
    <script>${lookScript({ mode: page.mode, accent: page.page.accent })}</script>
  </head>
  <body>
    <main class="static-page">
      <div class="static-view">${page.content}</div>
      ${side(page, video)}
    </main>
    <script>(${wireSeries.toString()})(document);</script>
  </body>
</html>
`;
}
