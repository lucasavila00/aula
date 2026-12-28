// The skeletons of a page: the empty shape of the page, which shows until its first picture is drawn. It has no
// text and no progress: the first picture of a video needs a few small files.
//
// Its boxes have the classes of the page itself (src/layout.ts), so nothing moves when the video appears. The build puts
// the CSS of these classes into the page (`generated/skeleton.css` of aula-ui), because the skeleton paints before the
// stylesheet loads. A page has the skeleton of its own view: the page writer keeps one (`player_page` of aula-site).
//
// A ring appears in the middle after `SPINNER_DELAY_MS`: a usual load ends before it, and shows no spinner. It is CSS
// only, so it needs no script and no timer.
//
// The skeleton is `position: absolute`, not `fixed`: it gives the page its height, so the scroll bar is there from the start.

import { STILL_PLACE } from "aula-engine/contract";

import {
  ARTICLE,
  ARTICLE_PLACE,
  ARTICLE_TEXT,
  BUTTONS,
  CONTROLS,
  LIST,
  MAIN,
  PLAYER,
  SIDE,
  SIDE_BOX,
  SIDE_HEAD,
  SIDE_OF_ARTICLE,
  SIDE_OF_PLAYER,
  SLIDES,
  SLIDES_BUTTONS,
  SLIDES_FRAME,
  SLIDES_PLACE,
  STAGE,
  TRACK,
  TRACK_BAR,
} from "../layout.ts";
import { SCREEN_STYLE, screenBox, spans } from "./markup.ts";

/** The time from the first paint to the spinner. */
export const SPINNER_DELAY_MS = 500;

/** The time in which the spinner appears. */
const SPINNER_FADE_MS = 200;

/** The time in which the picture of the video goes. */
const STILL_FADE_MS = 200;

/** The skeletons: one for each kind of page of a site, and `box`, the video box alone, of the player lite. */
export const SKELETONS = ["list", "video", "article", "slides"] as const;
export type SkeletonName = (typeof SKELETONS)[number] | "box";

/** A grey shape in the place of a text or of a control, with its size `size`. */
const shape = (size: string): string => `<div class="rounded-md bg-page-line ${size}"></div>`;

/** The look of Kumo's `LayerCard`, which the page has in the same places. */
const CARD = "overflow-hidden rounded-lg bg-kumo-base shadow-xs ring ring-kumo-line";

/** `count` lines of a text. */
const lines = (count: number): string =>
  Array.from({ length: count }, (_, at) => shape(`my-1.5 h-4 ${at === count - 1 ? "w-3/5" : "w-full"}`)).join("");

const SPINNER = `<div class="splash-spinner"></div>`;

/** The box of the video: the stage with the place of its picture, which the host fills, and the line of the seek bar. */
const PLAYER_BOX = `<div class="splash-picture ${PLAYER}"><div class="${STAGE}">${STILL_PLACE}${SPINNER}</div><div class="${CONTROLS}"><div class="${TRACK}"><div class="${TRACK_BAR}"></div></div><div class="${BUTTONS}"><div class="h-control"></div></div></div></div>`;

/** The side column: the title, the view switch, the tabs and a list with the classes `list`. */
const side = (place: string, list: string): string => {
  const rows = ["w-3/5", "w-4/5", "w-1/2", "w-2/3", "w-3/4", "w-1/2"].map((width) => shape(`h-5 flex-none ${width}`));
  const tabs = `<div class="flex h-10 flex-none items-center gap-5 px-4 max-wide:h-11">${shape("h-4 w-16")}${shape("h-4 w-20")}</div>`;
  return `<div class="${SIDE} ${place}"><div class="${CARD} ${SIDE_BOX}"><div class="${SIDE_HEAD}">${shape("h-7 w-3/4")}${shape("h-9 w-64 max-w-full max-wide:h-12")}</div>${tabs}<div class="${list}">${rows.join("")}</div></div></div>`;
};

/** The list of the side column: the height of the panel of the page. */
const SIDE_LIST = "flex min-h-60 flex-[1_1_0px] flex-col gap-5 overflow-hidden border-t border-page-line p-4";

/** A paragraph of an article with its picture, which has `inside`. */
const paragraph = (inside: string): string =>
  `${lines(4)}<div class="relative mt-4 mb-6 aspect-video w-full rounded-lg bg-page-line">${inside}</div>`;

/** A video of a list. */
const LIST_ROW = `<div class="flex gap-4 border-b border-page-line p-6 max-medium:p-4"><div class="aspect-video w-52 flex-none rounded-lg bg-page-line max-medium:w-30"></div><div class="flex min-w-0 flex-1 flex-col gap-3">${shape("h-5 w-1/2")}${shape("h-4 w-4/5")}</div></div>`;

/** The parts of the page of each skeleton. */
const PARTS: Readonly<Record<SkeletonName, string>> = {
  box: PLAYER_BOX,
  video: PLAYER_BOX + side(SIDE_OF_PLAYER, SIDE_LIST),
  slides: `<div class="splash-picture ${SLIDES_PLACE}"><div class="${SLIDES}"><div class="${SLIDES_FRAME}">${SPINNER}</div><div class="${SLIDES_BUTTONS}"><div class="h-9 max-wide:h-11"></div></div></div></div>${side(SIDE_OF_PLAYER, SIDE_LIST)}`,
  article: `<div class="${ARTICLE_PLACE}"><div class="${CARD} ${ARTICLE}"><div class="${ARTICLE_TEXT}">${shape("h-10 w-3/4 max-wide:hidden")}${shape("mt-10 mb-3 h-8 w-1/2 max-wide:mt-0")}${paragraph(SPINNER)}${paragraph("")}</div></div></div>${side(SIDE_OF_ARTICLE, `${SIDE_LIST} max-wide:hidden`)}`,
  list: `<div class="h-dvh overflow-hidden ${LIST}"><div class="flex flex-none flex-col gap-4">${shape("h-9 w-64 max-w-full")}${shape("h-5 w-96 max-w-full")}</div><div class="${CARD}">${LIST_ROW.repeat(8)}</div></div>`,
};

/** The inside of `#splash` of the skeleton `name`: the build writes it into the page. A screen reader gets "Loading". */
export function skeletonMarkup(name: SkeletonName): string {
  const view = name === "box" ? "video" : name;
  return `<p class="splash-loading" role="status">${spans(({ splash }) => splash.loading)}</p><div class="splash-page font-app ${MAIN}" data-view="${view}" aria-hidden="true">${PARTS[name]}</div>${name === "list" ? SPINNER : ""}${screenBox("", "#splash .splash-page,#splash .splash-loading,#splash .splash-spinner")}`;
}

/** The CSS of the skeletons, for a `<style>` in the head (after `PAGE_STYLE`, whose tokens it uses), with `layout`, the CSS
 * of their classes. The reset is in the layer `base`, as the one of the stylesheet: a class wins over it.
 *
 * At the end (`data-state="done"`) the skeleton hides at once. On the page of a video, React shows the side column after
 * the first picture: so the shape of the side column shows until React has rendered, and splash.ts removes the skeleton.
 * The picture that a host put there fades over the first picture of the player. */
export const skeletonStyle = (layout: string): string =>
  `
${layout}
@layer base{body{margin:0}#splash,#splash *{box-sizing:border-box;margin:0;border:0 solid}}
${SCREEN_STYLE}
#splash{position:absolute;inset:0 0 auto;z-index:1000;min-height:100dvh;background:var(--aula-page-canvas);color:var(--aula-page-fg);font:14px/20px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
#splash .splash-loading{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
#splash .splash-spinner{position:absolute;inset:0;width:48px;height:48px;margin:auto;border:4px solid;border-color:var(--aula-accent) var(--aula-accent) var(--splash-mark) var(--splash-mark);border-radius:50%;animation:splash-appear ${String(SPINNER_FADE_MS)}ms ease-out ${String(SPINNER_DELAY_MS)}ms both,splash-spin .9s linear infinite}
#splash>.splash-spinner{position:fixed}
#splash .splash-picture .splash-spinner{border-color:var(--aula-fg) var(--aula-fg) var(--aula-track) var(--aula-track)}
#splash .splash-still img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
#splash .splash-card{display:none;position:fixed;inset:0;height:max-content;margin:auto;width:calc(100% - 16px)}
#splash[data-failed] .splash-card{display:block}
#splash[data-failed] .splash-page,#splash[data-failed] .splash-spinner,#splash[data-failed] .splash-loading{display:none}
#splash[data-state="done"]:not([data-aula-screen="video"],[data-aula-screen="box"]){display:none}
#splash[data-state="done"]{background:none;pointer-events:none}
#splash[data-state="done"] .splash-page{background:none}
#splash[data-state="done"] .splash-picture{visibility:hidden}
#splash[data-state="done"] .splash-still img{visibility:visible;opacity:0;transition:opacity ${String(STILL_FADE_MS)}ms ease-out}
#splash[data-state="done"] .splash-loading{display:none}
@keyframes splash-appear{from{opacity:0}}
@keyframes splash-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){#splash .splash-spinner{animation:splash-appear ${String(SPINNER_FADE_MS)}ms ease-out ${String(SPINNER_DELAY_MS)}ms both}}
`.trim();
