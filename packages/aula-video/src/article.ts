// The article of a video (#1261): all its text on one page, for the reader who checks it or reads
// faster than the narrator speaks. For each chapter, its heading (`h2`, "2. The bundle", id `c2`),
// then a `p` for each paragraph (id `c2p3`): the written words of its `say` rows, the words of the
// captions. Each paragraph ends with a link that plays it in the video. No pictures and no notes
// for the author (the sources, the mechanism): the article needs no drawing. `staticViewPage` puts it in the page.

import type { ChapterText } from "@beff/aula-core/text";

import { escapeHtml, markId, viewHref } from "./views.ts";

const PLAY_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>`;

/** The article of the video `video` with the chapter texts `chapters` (chapter 1 first), as the
 * content of its static view. */
export function articleHtml(video: string, chapters: readonly ChapterText[]): string {
  const sections = chapters.map((chapter, at) => {
    const number = at + 1;
    const id = markId({ chapter: number, paragraph: null });
    const paragraphs = chapter.paragraphs.map((paragraph, p) => {
      const mark = { chapter: number, paragraph: p + 1 };
      const text = paragraph.says.map((say) => say.text).join(" ");
      const play = `<a class="play-link" href="${escapeHtml(viewHref(video, "video", mark))}" aria-label="Play this paragraph in the video">${PLAY_ICON}</a>`;
      return `<p id="${markId(mark)}">${escapeHtml(text)} ${play}</p>`;
    });
    return `<section aria-labelledby="${id}"><h2 id="${id}">${String(number)}. ${escapeHtml(chapter.heading)}</h2>${paragraphs.join("")}</section>`;
  });
  return `<article class="article">${sections.join("")}</article>`;
}
