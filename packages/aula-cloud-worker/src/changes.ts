// What a commit changes, for the pages and list: the diff of two snapshots joined with their
// items (changes-for.ts makes the diff on demand with the engine of aula; no diff is stored). The
// line diff of a changed chapter is the `timeline` of the diff, and only its tags (` `, `-`, `+`)
// are read here.

import {
  type Changes,
  type ChapterChange,
  type Diff,
  type ScriptKind,
  type ScriptLine,
  type Snapshot,
  type SnapshotChapterEntry,
  type SnapshotItem,
  type VideoChange,
} from "aula-cloud-core";

const KINDS: readonly ScriptKind[] = ["paragraph", "say", "show", "open", "embed"];

const kindOf = (kind: string): ScriptKind => KINDS.find((one) => one === kind) ?? "say";

const line = (change: ScriptLine["change"], item: SnapshotItem): ScriptLine => ({
  change,
  kind: kindOf(item.kind),
  seconds: item.seconds,
  text: item.text,
  timing: item.timing,
});

/** The lines of a changed chapter: each line of the timeline is an item of the head chapter (` `
 * or `+`) and of the base chapter (` ` or `-`), in order. */
function timelineLines(timeline: string, before: SnapshotChapterEntry, after: SnapshotChapterEntry): ScriptLine[] {
  const old = [...before.items];
  const next = [...after.items];
  const lines: ScriptLine[] = [];
  for (const row of timeline.split("\n")) {
    // A line of an item starts with its tag and its kind; a text of more lines goes on below it.
    if (!/^[ +-][a-z]+ /.test(row)) continue;
    const tag = row[0];
    if (tag === " ") {
      next.shift();
      const item = old.shift();
      if (item == null) throw new Error(`the timeline of ${after.id} has more lines than its chapters`);
      lines.push(line("same", item));
    } else if (tag === "-") {
      const item = old.shift();
      if (item == null) throw new Error(`the timeline of ${after.id} has more lines than its chapters`);
      lines.push(line("removed", item));
    } else if (tag === "+") {
      const item = next.shift();
      if (item == null) throw new Error(`the timeline of ${after.id} has more lines than its chapters`);
      lines.push(line("added", item));
    }
  }
  if (old.length > 0 || next.length > 0) {
    throw new Error(`the timeline of ${after.id} does not match its chapters: the stored files are not of one build`);
  }
  return lines;
}

/** What `diff` changes from `baseCommit` (null: no base snapshot, each video is new) to `head`.
 * `link` gives the link of a video of this version, or of the published one for a removed video. */
export function changesOf(
  baseCommit: string | null | undefined,
  diff: Diff,
  base: Snapshot | null | undefined,
  head: Snapshot,
  link: (video: string, removed: boolean) => string | null | undefined,
): Changes {
  const videos: VideoChange[] = diff.videos.map((video) => {
    const before = base?.videos.find(({ id }) => id === video.id);
    const after = head.videos.find(({ id }) => id === video.id);
    const shown = after ?? before;
    if (shown == null) throw new Error(`the diff names the video ${video.id} that no snapshot has`);
    const whole = (side: typeof before, change: ScriptLine["change"]): ChapterChange[] =>
      (side?.chapters ?? []).map((chapter) => ({
        id: chapter.id,
        heading: chapter.heading,
        state: change === "added" ? "new" : "removed",
        lines: chapter.items.map((item) => line(change, item)),
        fingerprint: {
          before: change === "removed" ? chapter.fingerprint : null,
          after: change === "added" ? chapter.fingerprint : null,
        },
      }));
    let chapters: ChapterChange[];
    if (video.state === "new") chapters = whole(after, "added");
    else if (video.state === "removed") chapters = whole(before, "removed");
    else {
      chapters = (video.chapters ?? []).map((chapter): ChapterChange => {
        const old = before?.chapters.find(({ id }) => id === chapter.id);
        const next = after?.chapters.find(({ id }) => id === chapter.id);
        const heading = (next ?? old)?.heading ?? chapter.id;
        const fingerprint = { before: old?.fingerprint, after: next?.fingerprint };
        if (chapter.state === "new") {
          return {
            id: chapter.id,
            heading,
            state: "new",
            lines: (next?.items ?? []).map((item) => line("added", item)),
            fingerprint,
          };
        }
        if (chapter.state === "removed") {
          return {
            id: chapter.id,
            heading,
            state: "removed",
            lines: (old?.items ?? []).map((item) => line("removed", item)),
            fingerprint,
          };
        }
        if (chapter.state === "same" || chapter.timeline == null || old == null || next == null) {
          return { id: chapter.id, heading, state: chapter.state, lines: null, fingerprint };
        }
        return {
          id: chapter.id,
          heading,
          state: "changed",
          lines: timelineLines(chapter.timeline, old, next),
          fingerprint,
        };
      });
    }
    return {
      id: video.id,
      title: shown.title,
      state: video.state,
      whole: video.whole === true,
      head: { changed: video.head === "changed", before: before?.head, after: after?.head },
      link: link(video.id, video.state === "removed"),
      chapters,
    };
  });
  return { base: baseCommit, aula: diff.aula, videos };
}
