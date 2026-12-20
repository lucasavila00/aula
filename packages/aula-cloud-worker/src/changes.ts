// What a commit changes, for the pages and list: the diff of two snapshots joined with their
// titles, headings and links (changes-for.ts makes the diff on demand with the engine of aula;
// no diff is stored). The Worker reads the paragraphs of the diff; it does not parse a timeline.

import {
  type Changes,
  type ChapterChange,
  type Diff,
  type DiffChapter,
  type DiffParagraph,
  manyChanges,
  type ParagraphChange,
  type Snapshot,
  type SnapshotChapterEntry,
  videoAt,
  type VideoChange,
} from "aula-cloud-core";

const paragraphsOf = (
  paragraphs: readonly DiffParagraph[] | null | undefined,
  link: string | null | undefined,
): ParagraphChange[] =>
  (paragraphs ?? []).map((paragraph) => ({
    state: paragraph.state,
    seconds: paragraph.seconds ?? null,
    text: paragraph.text,
    link: link == null ? null : videoAt(link, paragraph.seconds),
  }));

const secondsOf = (chapters: readonly SnapshotChapterEntry[] | undefined): number | null => {
  if (chapters == null || chapters.length === 0) return null;
  let total = 0;
  for (const chapter of chapters) {
    if (chapter.seconds == null) return null;
    total += chapter.seconds;
  }
  return total;
};

const chapterOf = (
  chapter: DiffChapter,
  heading: string,
  fingerprint: { readonly before: string | null | undefined; readonly after: string | null | undefined },
  link: string | null | undefined,
): ChapterChange => {
  const seconds = chapter.seconds ?? null;
  return {
    id: chapter.id,
    heading,
    state: chapter.state,
    seconds,
    narration: chapter.narration === true,
    picture: chapter.picture === true,
    paragraphs: paragraphsOf(chapter.paragraphs, link),
    fingerprint,
    link: link == null || chapter.state === "same" ? null : videoAt(link, seconds),
  };
};

/** What `diff` changes from `baseCommit` (null: no base snapshot, each video is new) to `head`.
 * `link` gives the link of a video of this version, or of the published one for a removed video.
 * `href` gives the page of the diff of one video. */
export function changesOf(
  baseCommit: string | null | undefined,
  diff: Diff,
  base: Snapshot | null | undefined,
  head: Snapshot,
  link: (video: string, removed: boolean) => string | null | undefined,
  href: (video: string) => string | null | undefined = () => null,
): Changes {
  const videos: VideoChange[] = diff.videos.map((video) => {
    const before = base?.videos.find(({ id }) => id === video.id);
    const after = head.videos.find(({ id }) => id === video.id);
    const shown = after ?? before;
    if (shown == null) throw new Error(`the diff names the video ${video.id} that no snapshot has`);
    const play = link(video.id, video.state === "removed");
    const chapters = (video.chapters ?? []).map((chapter): ChapterChange => {
      const old = before?.chapters.find(({ id }) => id === chapter.id);
      const next = after?.chapters.find(({ id }) => id === chapter.id);
      const heading = (next ?? old)?.heading ?? chapter.id;
      const seconds = chapter.seconds ?? next?.seconds ?? old?.seconds ?? null;
      return chapterOf(
        { ...chapter, seconds },
        heading,
        { before: old?.fingerprint, after: next?.fingerprint },
        play,
      );
    });
    return {
      id: video.id,
      title: shown.title,
      state: video.state,
      whole: video.whole === true,
      seconds: secondsOf(shown.chapters),
      head: { changed: video.head === "changed", before: before?.head, after: after?.head },
      link: play,
      href: href(video.id),
      chapters,
    };
  });
  const changes = { base: baseCommit, aula: diff.aula, many: false, videos };
  return { ...changes, many: manyChanges(changes) };
}
