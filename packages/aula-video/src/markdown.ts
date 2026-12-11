// The Markdown of a video (#1263): all its text in one file, `<video>/index.md`, for an agent or
// an LLM to read with one request instead of running the app. The text only: `#` title, then per
// chapter its heading (`##`, numbered as its card) and one paragraph per paragraph (the written
// words of its `say` rows, as the article has them), after the notice of the video when it has
// one (`theme.picture.notice`). No pictures, no sources, no notes for the
// author. Pure functions of the chapter texts. The text of a paragraph (`paragraphText`) is the
// one helper of it: the Markdown and the article of the app read the same words with it.

import type { ChapterText } from "@beff/aula-core/text";

/** The text of a paragraph: the written words of its `say` rows, joined with one space. Its notes
 * for the author (the sources, the mechanism) are not in it. */
export const paragraphText = (paragraph: ChapterText["paragraphs"][number]): string =>
  paragraph.says.map((say) => say.text).join(" ");

/** `text` with its Markdown marks escaped: the characters that would change how a Markdown reader
 * shows the words, and a list or ordered-list start of a line. */
export const escapeMarkdown = (text: string): string =>
  text
    .replaceAll("\\", "\\\\")
    .replace(/[`*_[\]#>|~]/g, "\\$&")
    .replace(/^([0-9]+)([.)])(\s)/, "$1\\$2$3")
    .replace(/^([-+])(\s)/, "\\$1$2");

/** The Markdown of a video with the title `title` and the chapter texts `chapters` (chapter 1
 * first): the notice of the video (`notice`, null for none) as its first line, its `#` title,
 * then per chapter its `##` heading with its number and a paragraph for each paragraph of the
 * chapter. */
export function videoMarkdown(title: string, chapters: readonly ChapterText[], notice: string | null = null): string {
  const parts = [...(notice === null ? [] : [escapeMarkdown(notice)]), `# ${escapeMarkdown(title)}`];
  for (const [at, chapter] of chapters.entries()) {
    const paragraphs = chapter.paragraphs.map((paragraph) => escapeMarkdown(paragraphText(paragraph)));
    parts.push([`## ${String(at + 1)}. ${escapeMarkdown(chapter.heading)}`, ...paragraphs].join("\n\n"));
  }
  return `${parts.join("\n\n")}\n`;
}

/** `llms.txt` of a site (#1263): the site's title as `#`, then one row per video of `videos` (in
 * list order), linking its `index.md`, with the notice of the video after the link when it has
 * one. The caller lists only the videos that have the file. */
export function llmsTxt(
  title: string,
  videos: readonly { id: string; title: string; notice?: string | null }[],
): string {
  const rows = videos.map(
    (video) =>
      `- [${escapeMarkdown(video.title)}](${encodeURIComponent(video.id)}/index.md)${
        video.notice === undefined || video.notice === null ? "" : `: ${escapeMarkdown(video.notice)}`
      }`,
  );
  return `# ${escapeMarkdown(title)}\n\n${rows.join("\n")}\n`;
}
