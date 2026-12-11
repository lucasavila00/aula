// The Markdown of a video (#1263): all its text in one file, `<video>/index.md`, for an agent or
// an LLM to read with one request instead of running the app. The text only: `#` title, then per
// chapter its heading (`##`, numbered as its card) and one paragraph per paragraph (the written
// words of its `say` rows, as the article has them). No pictures, no sources, no notes for the
// author. Pure functions of the chapter texts, like `articleData`.

import type { ChapterText } from "@beff/aula-core/text";

/** `text` with its Markdown marks escaped: the characters that would change how a Markdown reader
 * shows the words, and a list or ordered-list start of a line. */
export const escapeMarkdown = (text: string): string =>
  text
    .replaceAll("\\", "\\\\")
    .replace(/[`*_[\]#>|~]/g, "\\$&")
    .replace(/^([0-9]+)([.)])(\s)/, "$1\\$2$3")
    .replace(/^([-+])(\s)/, "\\$1$2");

/** The Markdown of a video with the title `title` and the chapter texts `chapters` (chapter 1
 * first): its `#` title, then per chapter its `##` heading with its number and a paragraph for
 * each paragraph of the chapter. */
export function videoMarkdown(title: string, chapters: readonly ChapterText[]): string {
  const parts = [`# ${escapeMarkdown(title)}`];
  for (const [at, chapter] of chapters.entries()) {
    const paragraphs = chapter.paragraphs.map((paragraph) =>
      escapeMarkdown(paragraph.says.map((say) => say.text).join(" ")),
    );
    parts.push([`## ${String(at + 1)}. ${escapeMarkdown(chapter.heading)}`, ...paragraphs].join("\n\n"));
  }
  return `${parts.join("\n\n")}\n`;
}

/** `llms.txt` of a site (#1263): the site's title as `#`, then one row per video of `videos` (in
 * list order), linking its `index.md`. The caller lists only the videos that have the file. */
export function llmsTxt(title: string, videos: readonly { id: string; title: string }[]): string {
  const rows = videos.map((video) => `- [${escapeMarkdown(video.title)}](${encodeURIComponent(video.id)}/index.md)`);
  return `# ${escapeMarkdown(title)}\n\n${rows.join("\n")}\n`;
}
