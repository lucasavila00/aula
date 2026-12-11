// The parts of the side column (#1260), as HTML: the player page and each static view (the article,
// #1261) render them with these functions, so the two pages have the same markup and the same CSS
// (app.css). The side column has the title block of the video (its title and the view switch),
// then the playlist box (the level of the series: the list of videos), then the parts of the
// video. The player renders them in the browser (markup.ts, view.ts), and `aula site`
// renders a static view in Node.

import type { Video } from "./video-types.ts";
import { escapeHtml } from "./views.ts";

const SERIES_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>`;

/** The title block of the video: its title `title` as the element `heading`, then the view switch
 * `views` (the HTML of `viewSwitch`) and the Markdown link `markdown` (#1263, the HTML of
 * `markdownLink`; empty when the video has no Markdown file). The player page has the title as its
 * `h1`; a static view has the `h1` in the view, so its title block has a `p`. */
export function titleBlockHtml(block: {
  title: string;
  heading: "h1" | "p";
  views: string;
  markdown?: string;
}): string {
  const { title, heading, views, markdown = "" } = block;
  return `<div class="title-block"><${heading} class="video-title">${escapeHtml(title)}</${heading}>${views}${markdown}</div>`;
}

/** The playlist box (#1260), under the title block: a box of its own for the level of the series.
 * Its header is the button that opens and closes it: the name of the series `series` and the
 * sections and the place `meta` ("Video 3 of 21"), with a chevron. Open, the list of videos (the
 * rows `rows`, the HTML of `videoRowsHtml`, and the states of the player: loading, no videos)
 * shows in the box, under the header, with its own scroll. A list of one video (`many` false) has
 * no box. */
export function playlistHtml(box: { series: string; meta: string; many: boolean; rows: string }): string {
  const { series, meta, many, rows } = box;
  return [
    `<div class="playlist"${many ? "" : " hidden"}>`,
    `<button type="button" class="series" aria-expanded="false" aria-controls="panel-videos">`,
    `<span class="series-name">${escapeHtml(series)}</span><span class="video-meta">${escapeHtml(meta)}</span>${SERIES_ICON}</button>`,
    `<div class="playlist-list" role="region" id="panel-videos" aria-label="Videos" tabindex="-1" hidden>`,
    `<nav aria-label="Videos">`,
    `<p class="loading muted" role="status" aria-live="polite" hidden>Loading videos…</p>`,
    `<p class="empty muted" hidden>No videos yet.</p>`,
    `<ol aria-label="Videos">${rows}</ol></nav></div></div>`,
  ].join("");
}

/** The inside of a row: the lead `lead` (a number, or none), the title, and under it the line
 * `sub` with its attributes (none: no line), then the trail `trail` (none: no trail). */
function rowInside(
  lead: string,
  title: string,
  sub: { text: string; attributes: string } | null,
  trail: string | null,
): string {
  const number = lead === "" ? "" : `<span class="number">${escapeHtml(lead)}</span>`;
  const line = sub === null ? "" : `<span ${sub.attributes}>${escapeHtml(sub.text)}</span>`;
  const end = trail === null ? "" : `<span class="trail">${escapeHtml(trail)}</span>`;
  return `<span class="lead">${number}</span><span class="text"><span class="title">${escapeHtml(title)}</span>${line}</span>${end}`;
}

/** The rows of the list of videos `videos`, with `chosen` marked (`aria-current="true"`). Each row
 * has its number (its place in the list, across the sections; a list of one video has none), its
 * title and, under it, its id (the description of the row). The videos of a section come under
 * its heading, in its own list, and a section in a section is a list in its list. A row is a button
 * (the player: a click picks the video, `data-id`), or with `href` a link to the page of the video
 * (a static view). */
export function videoRowsHtml(
  videos: readonly Video[],
  chosen: string | null,
  href: ((video: Video) => string) | null,
): string {
  const many = videos.length > 1;
  /** The open sections, from the root down: the id of each and the HTML of its items. */
  const top: string[] = [];
  let open: { id: string; items: string[]; heading: string }[] = [];
  const close = (count: number): void => {
    while (open.length > count) {
      const done = open.pop();
      if (done === undefined) break;
      (open.at(-1)?.items ?? top).push(`<li class="section">${done.heading}${done.items.join("")}</ol></li>`);
    }
  };
  for (const [index, video] of videos.entries()) {
    const sections = video.sections;
    let kept = 0;
    while (kept < open.length && kept < sections.length && open[kept]?.id === sections[kept]?.id) kept += 1;
    close(kept);
    for (const [depth, section] of sections.entries()) {
      if (depth < kept) continue;
      const id = `section-${String(index)}-${String(depth)}`;
      const tag = depth === 0 ? "h3" : depth === 1 ? "h4" : "h5";
      open.push({
        id: section.id,
        items: [],
        heading: `<${tag} id="${id}">${escapeHtml(section.title)}</${tag}><ol aria-labelledby="${id}">`,
      });
    }
    const lead = many ? `${String(index + 1)}.` : "";
    const label = many ? `${lead} ${video.title}` : video.title;
    const described = `video-id-${String(index)}`;
    const inside = rowInside(
      lead,
      video.title,
      { text: video.id, attributes: `class="sub id" aria-hidden="true" id="${described}"` },
      null,
    );
    const current = video.id === chosen ? ` aria-current="true"` : "";
    const attributes = `class="row" data-id="${escapeHtml(video.id)}" aria-label="${escapeHtml(label)}" aria-describedby="${described}"${current}`;
    const row =
      href === null
        ? `<button ${attributes}>${inside}</button>`
        : `<a href="${escapeHtml(href(video))}" ${attributes}>${inside}</a>`;
    (open.at(-1)?.items ?? top).push(`<li>${row}</li>`);
  }
  close(0);
  return top.join("");
}

/** The number of the chapter `index`: the number on its card, and 0 for the title card (`c0`). */
const chapterNumber = (index: number): string => `${String(index)}.`;

/** The inside of the row of the chapter `index` with the title `title` and, in the player, its
 * start `at` and its length `length` (as the clock shows them); a static view has no times. */
export const chapterRowHtml = (index: number, title: string, times: { at: string; length: string } | null): string =>
  rowInside(
    chapterNumber(index),
    title,
    times === null ? null : { text: times.at, attributes: `class="sub at"` },
    times === null ? null : times.length,
  );

/** The name of the row of the chapter `index`: its number, its start (in the player) and its
 * title. */
export const chapterLabel = (index: number, title: string, at: string | null): string =>
  [chapterNumber(index), at ?? "", title].filter((part) => part !== "").join(" ");
