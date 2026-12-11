// The article of a video (#1261): all its text on one page, for the reader who checks it or reads
// faster than the narrator speaks. The title of the video is its one `h1` (id `c0`, as the title
// card). For each chapter, its heading (`h2`, "2. The bundle", id `c2`),
// then a `p` for each paragraph (id `c2p3`): the written words of its `say` rows, the words of the
// captions. No links into the video (the view switch has the place) and no notes for the author
// (the sources, the mechanism): the text needs no drawing. `staticViewPage` puts it in the page.
//
// With the stills of the video (#1265, `slides` given), each paragraph has the still of its last
// frame above its text, and the id is on the element that holds both, so a link to `#c2p3` shows
// the still first. The stills are the PNG files of `<video>/slides/` (#1262 will show the same
// files on its slides page); their `src` is from the site root, because the page's `<base href>`
// is the site root, so the path also works under a base path. The `alt` of a still is the notes
// of its `show` rows joined, or empty when it has none: the text below the still says as much.

import type { ChapterText } from "@beff/aula-core/text";

import { escapeHtml } from "./views.ts";

/** The article of a video with the title `title` and the chapter texts `chapters` (chapter 1
 * first), as the content of its static view. `slides` is the folder of the stills of the video
 * from the site root (`<video>/slides`), or null (the default) for the text only. */
export function articleHtml(title: string, chapters: readonly ChapterText[], slides: string | null = null): string {
  const sections = chapters.map((chapter, at) => {
    const number = at + 1;
    const id = `c${String(number)}`;
    const paragraphs = chapter.paragraphs.map((paragraph, p) => {
      const text = paragraph.says.map((say) => say.text).join(" ");
      const pid = `${id}p${String(p + 1)}`;
      const body = `<p${slides === null ? ` id="${pid}"` : ""}>${escapeHtml(text)}</p>`;
      if (slides === null) return body;
      const alt = paragraph.moves.map((move) => move.note).join(" ");
      const still = `<figure class="still"><img src="${escapeHtml(`${slides}/${pid}.png`)}" width="1280" height="720" loading="lazy" decoding="async" alt="${escapeHtml(alt)}" /></figure>`;
      return `<div class="paragraph" id="${pid}">${still}${body}</div>`;
    });
    return `<section aria-labelledby="${id}"><h2 id="${id}">${String(number)}. ${escapeHtml(chapter.heading)}</h2>${paragraphs.join("")}</section>`;
  });
  return `<article class="article"><h1 id="c0">${escapeHtml(title)}</h1>${sections.join("")}</article>`;
}
