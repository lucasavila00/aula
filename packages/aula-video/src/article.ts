// The article of a video (#1261): all its text on one page, for the reader who checks it or reads
// faster than the narrator speaks. The title of the video is its one `h1` (id `c0`, as the title
// card). For each chapter, its heading (`h2`, "2. The bundle", id `c2`),
// then a `p` for each paragraph (id `c2p3`): the written words of its `say` rows, the words of the
// captions. No pictures, no links into the video (the view switch has the place) and no notes for
// the author (the sources, the mechanism): the article needs no drawing. `staticViewPage` puts it in the page.

import type { ChapterText } from "@beff/aula-core/text";

import { escapeHtml } from "./views.ts";

/** The article of a video with the title `title` and the chapter texts `chapters` (chapter 1
 * first), as the content of its static view. */
export function articleHtml(title: string, chapters: readonly ChapterText[]): string {
  const sections = chapters.map((chapter, at) => {
    const number = at + 1;
    const id = `c${String(number)}`;
    const paragraphs = chapter.paragraphs.map((paragraph, p) => {
      const text = paragraph.says.map((say) => say.text).join(" ");
      return `<p id="${id}p${String(p + 1)}">${escapeHtml(text)}</p>`;
    });
    return `<section aria-labelledby="${id}"><h2 id="${id}">${String(number)}. ${escapeHtml(chapter.heading)}</h2>${paragraphs.join("")}</section>`;
  });
  return `<article class="article"><h1 id="c0">${escapeHtml(title)}</h1>${sections.join("")}</article>`;
}
