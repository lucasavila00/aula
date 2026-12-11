// The article of a video (#1261): all its text on one page, for the reader who checks it or reads
// faster than the narrator speaks. `aula site` writes it as `<video>/article.json`, and `aula web`
// serves the same bytes; the app renders it in the browser (#1281). The title of the video is its
// one `h1` (id `c0`, as the title card). For each chapter, its heading (`h2`, "2. The bundle", id
// `c2`), then a `p` for each paragraph (id `c2p3`): the written words of its `say` rows, the words
// of the captions. No links into the video (the view switch has the place) and no notes for the
// author (the sources, the mechanism). The still of each paragraph (#1265) is not in this file: the
// app draws it in the browser with the build of the player.

import type { ChapterText } from "@beff/aula-core/text";

import type { PlayerTheme } from "./video-types.ts";

/** `<video>/article.json`: the title of the video, and the heading and the paragraphs of each
 * chapter (chapter 1 first). With them, the fields of its theme that give the look of the page (the
 * mode and the accent) and the video's values of the settings: the article shows them before the
 * build loads the video. */
export interface ArticleData {
  title: string;
  chapters: { heading: string; paragraphs: string[] }[];
  theme: PlayerTheme;
}

/** The article of a video with the title `title`, the chapter texts `chapters` (chapter 1 first)
 * and the fields `theme` of its theme. A paragraph is the written words of its `say` rows. */
export function articleData(title: string, chapters: readonly ChapterText[], theme: PlayerTheme): ArticleData {
  return {
    title,
    chapters: chapters.map((chapter) => ({
      heading: chapter.heading,
      paragraphs: chapter.paragraphs.map((paragraph) => paragraph.says.map((say) => say.text).join(" ")),
    })),
    theme,
  };
}

/** The rows of the chapters of an article: the title card (the title of the video, row `0.`), then
 * the heading of each chapter, as the chapter rows of the player. */
export const articleTitles = (article: Pick<ArticleData, "title" | "chapters">): string[] => [
  article.title,
  ...article.chapters.map((chapter) => chapter.heading),
];
