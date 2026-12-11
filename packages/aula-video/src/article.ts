// The article of a video (#1261): all its text on one page, for the reader who checks it or reads
// faster than the narrator speaks. The title of the video is its one `h1` (id `c0`, as the title
// card). For each chapter, its heading (`h2`, "2. The bundle", id `c2`),
// then a `p` for each paragraph (id `c2p3`): the written words of its `say` rows, the words of the
// captions. No links into the video (the view switch has the place) and no notes for the author
// (the sources, the mechanism): the text needs no drawing. `staticViewPage` puts it in the page.
//
// With the frames of the stills (`stillFrames` given, #1265), each paragraph has its text first
// and an empty still placeholder below it — `<figure class="still" data-chapter data-frame
// data-alt>` — both in a wrapper that carries the id, so a link to `#c2p3` shows its text first,
// as a chapter's rows do (its `say` rows come before its `show` rows). The web app's article
// script paints each placeholder in the browser when the page loads (no picture file is ever
// written); `data-alt` is the notes of its `show` rows joined, or empty when it has none — the
// text above the still says as much.

import type { ChapterText } from "@beff/aula-core/text";

import { escapeHtml } from "./views.ts";

/** The article of a video with the title `title` and the chapter texts `chapters` (chapter 1
 * first), as the content of its static view. `stillFrames` is, by chapter then paragraph, the
 * frame of the still of each paragraph (its last frame); with none (the default) the article is
 * text only. */
export function articleHtml(
  title: string,
  chapters: readonly ChapterText[],
  stillFrames?: readonly (readonly number[])[],
): string {
  const sections = chapters.map((chapter, at) => {
    const number = at + 1;
    const id = `c${String(number)}`;
    const paragraphs = chapter.paragraphs.map((paragraph, p) => {
      const text = paragraph.says.map((say) => say.text).join(" ");
      const pid = `${id}p${String(p + 1)}`;
      const body = `<p${stillFrames === undefined ? ` id="${pid}"` : ""}>${escapeHtml(text)}</p>`;
      if (stillFrames === undefined) return body;
      const frame = stillFrames[at]?.[p] ?? 0;
      const alt = paragraph.moves.map((move) => move.note).join(" ");
      const still = `<figure class="still" data-chapter="${String(at)}" data-frame="${String(frame)}" data-alt="${escapeHtml(alt)}"></figure>`;
      return `<div class="paragraph" id="${pid}">${body}${still}</div>`;
    });
    return `<section aria-labelledby="${id}"><h2 id="${id}">${String(number)}. ${escapeHtml(chapter.heading)}</h2>${paragraphs.join("")}</section>`;
  });
  return `<article class="article"><h1 id="c0">${escapeHtml(title)}</h1>${sections.join("")}</article>`;
}
