// The Markdown of a video (#1263): all its text in one file, `<video>/index.md`, for an agent or
// an LLM to read with one request instead of running the app. The text only: `#` title, then per
// chapter its heading (`##`, numbered as its card) and one paragraph per paragraph (the written
// words of its `say` items, as the article has them), with the notice of the video when it has
// one (`theme.picture.notice`) in a YAML front matter block before the title (#1346). No pictures,
// no sources, no notes for the author. Pure functions of the chapter texts. The text of a paragraph
// (`paragraphText`) is the one helper of it: the Markdown and the article of the app read the same
// words with it.

import type { ChapterText } from "aula-engine";

/** The text of a paragraph: the written words of its `say` items, joined with one space. Its notes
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

/** `text` as a YAML double-quoted string: `\` and `"` escaped, so a value with a `:` or a `#`
 * stays one string for a YAML reader (#1346). */
const yamlDoubleQuoted = (text: string): string => `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

/** The Markdown of a video with the title `title` and the chapter texts `chapters` (chapter 1
 * first): when the video has a notice (`notice`, null for none), a YAML front matter block with
 * its `title` and `notice` before its `#` title (#1346; no notice, no front matter), then per
 * chapter its `##` heading with its number and a paragraph for each paragraph of the chapter. */
export function videoMarkdown(
  title: string,
  chapters: readonly ChapterText[],
  notice: string | null | undefined,
): string {
  const frontMatter =
    notice == null ? [] : [`---\ntitle: ${yamlDoubleQuoted(title)}\nnotice: ${yamlDoubleQuoted(notice)}\n---`];
  const parts = [...frontMatter, `# ${escapeMarkdown(title)}`];
  for (const [at, chapter] of chapters.entries()) {
    const paragraphs = chapter.paragraphs.map((paragraph) => escapeMarkdown(paragraphText(paragraph)));
    parts.push([`## ${String(at + 1)}. ${escapeMarkdown(chapter.heading)}`, ...paragraphs].join("\n\n"));
  }
  return `${parts.join("\n\n")}\n`;
}

/** A video of `llms.txt`: its id, its title and its notice (null: none). */
interface LlmsVideo {
  id: string;
  title: string;
  notice?: string | null | undefined;
}

/** `llms.txt` of a site (#1263, #1347, #1642): the site's title as `#`, then one row per video
 * (in list order), linking its `index.md`; in a library, the rows of each series are under its
 * title as `##`. A notice is marked as a notice, never as the description of its link: when every
 * video has the same notice, it is written once as a `> Notice: …` blockquote under the title and
 * nothing follows the links; when the notices differ (some videos have none, or a different
 * text), each one that has a notice has `: Notice: …` after its link. The caller lists only the
 * videos that have the file, and only the series that have one of them. */
export function llmsTxt(site: {
  root: "library" | "series" | "video";
  title: string;
  series: readonly { title: string; videos: readonly LlmsVideo[] }[];
}): string {
  const videos = site.series.flatMap((series) => series.videos);
  const notices = videos.map((video) => video.notice);
  const first = notices[0];
  const shared = first != null && notices.every((notice) => notice === first) ? first : null;
  const rows = (list: readonly LlmsVideo[]): string =>
    list
      .map(
        (video) =>
          `- [${escapeMarkdown(video.title)}](${encodeURIComponent(video.id)}/index.md)${
            shared != null || video.notice == null ? "" : `: Notice: ${escapeMarkdown(video.notice)}`
          }`,
      )
      .join("\n");
  const heading =
    shared == null
      ? `# ${escapeMarkdown(site.title)}`
      : `# ${escapeMarkdown(site.title)}\n\n> Notice: ${escapeMarkdown(shared)}`;
  const body =
    site.root === "library"
      ? site.series.map((series) => `## ${escapeMarkdown(series.title)}\n\n${rows(series.videos)}`).join("\n\n")
      : rows(videos);
  return `${heading}\n\n${body}\n`;
}
