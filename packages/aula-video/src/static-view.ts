// The page of a static view of a video (#1260): the chrome that the article (#1261) and the later
// views share. `aula site` writes it as plain HTML, and `aula web` serves the same bytes. It needs no
// engine and no narrator, so it shows at once.
//
// The page has the title block of the player page (the title, the sections and "Video 3 of 5",
// then the view switch), the list of the chapters (each row a link to `#c<n>`), then the view, and
// at its end the link to the same view of the next video. It uses the style sheet of the player
// page: in the wide layout the title block and the list are in a side column of 360 px; in the other
// layouts they are above the view, and the list is in a closed `details`. Two small scripts: one in
// the head sets the mode and the accent of the page before it paints (the mode of the theme, else
// the kept Appearance of the player, else the mode of the browser), and one at the end puts the
// place in view (the first element with a `c<n>` or `c<n>p<m>` id in view) in the fragment of the
// page and of the links of the switch. Without scripts the page works, and the switch opens the
// other views at their start.

import type { Theme } from "@beff/aula-core";

import type { Video } from "./video-types.ts";
import { escapeHtml, nextOf, titleOf, type ViewName, viewHref, VIEWS, viewSwitch } from "./views.ts";

/** The key of the player's Appearance setting in `localStorage`: `{ "mode": "dark" }` (#1214). */
export const MODE_KEY = "aula.mode";

/** A static view of the video at `index` of `videos`. */
export interface StaticView {
  videos: readonly Video[];
  index: number;
  view: ViewName;
  /** The title of each chapter, chapter 1 first. */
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

/** The script after the list of the chapters: the list is closed but in the wide layout, before
 * the view loads, so the scroll to a fragment sees the final layout. */
const LIST_SCRIPT = `(() => {
  const list = document.querySelector(".static-chapters");
  const wide = matchMedia("(width >= 1100px)");
  const fit = () => { list.open = wide.matches; };
  fit();
  wide.addEventListener("change", fit);
})();`;

/** The script that keeps the place in view in the fragment of the page and of the links of the
 * switch: the element of the fragment while it is in view, else the first one in view. It replaces
 * the fragment, so a scroll adds no entry to the history. */
const PLACE_SCRIPT = `(() => {
  const links = [...document.querySelectorAll(".views a")];
  const places = [...document.querySelectorAll(".static-view [id]")].filter((el) => /^c\\d+(p\\d+)?$/.test(el.id));
  const show = (hash) => {
    for (const link of links) link.href = link.href.split("#")[0] + hash;
  };
  const named = () => places.find((el) => "#" + el.id === location.hash);
  const inView = (el) => {
    const box = el.getBoundingClientRect();
    return box.bottom > 0 && box.top < innerHeight;
  };
  show(named() ? location.hash : "");
  addEventListener("hashchange", () => show(named() ? location.hash : ""));
  let queued = false;
  addEventListener("scroll", () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const kept = named();
      const first = kept && inView(kept) ? kept : places.find(inView);
      const hash = first ? "#" + first.id : "";
      show(hash);
      if (hash !== location.hash) history.replaceState(history.state, "", location.pathname + location.search + hash);
    });
  }, { passive: true });
})();`;

/** The title block of a static view: the title of the video as the `h1`, its sections and its
 * place, then the view switch. */
function titleBlock(page: StaticView, video: Video): string {
  const { title, meta } = titleOf(page.videos, page.index);
  return [
    `<div class="title-block">`,
    `<h1 class="video-title">${escapeHtml(title)}</h1>`,
    meta === "" ? "" : `<p class="video-meta">${escapeHtml(meta)}</p>`,
    viewSwitch(video.id, video.views, page.view, null),
    `</div>`,
  ].join("");
}

/** The list of the chapters: a row for each, with its number and its title, a link to its place in
 * the view. */
function chapterList(page: StaticView, video: Video): string {
  const rows = page.chapters.map((title, at) => {
    const href = viewHref(video.id, page.view, { chapter: at + 1, paragraph: null });
    const number = `${String(at + 1)}.`;
    return `<li><a class="row" href="${escapeHtml(href)}"><span class="lead"><span class="number">${number}</span></span><span class="text"><span class="title">${escapeHtml(title)}</span></span></a></li>`;
  });
  return `<details class="static-chapters" open><summary>Chapters</summary><ol class="chapters" aria-label="Chapters">${rows.join("")}</ol></details>`;
}

/** The link to the next video: to its view `view` when it has it, else to its player. */
function nextLink(page: StaticView): string {
  const next = nextOf(page.videos, page.index);
  if (next === null) return "";
  const view = next.video.views.includes(page.view) ? page.view : "video";
  return `<p class="next-link"><a href="${escapeHtml(viewHref(next.video.id, view, null))}">${escapeHtml(next.label)}</a></p>`;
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
    <div class="static-page">
      <aside class="static-side">${titleBlock(page, video)}${chapterList(page, video)}<script>${LIST_SCRIPT}</script></aside>
      <div class="static-view" role="main">${page.content}${nextLink(page)}</div>
    </div>
    <script>${PLACE_SCRIPT}</script>
  </body>
</html>
`;
}
