// The snapshot of a build (`aula build --json-metadata`) and the diff of two snapshots (`aula
// diff`, WIT `diff-snapshots`), as aula-cloud stores and renders them. The Worker validates the
// snapshot of the metadata file with Beff before it stores it: it is user input. A diff is made
// on demand from two stored snapshots and is never stored.

/** One item of a snapshot. */
export type SnapshotItem = {
  readonly kind: string;
  readonly seconds?: number | null | undefined;
  readonly text: string;
  readonly timing?: string | null | undefined;
};

/** One chapter of a snapshot. */
export type SnapshotChapterEntry = {
  readonly id: string;
  readonly heading: string;
  readonly fingerprint: string;
  readonly picture: string;
  readonly seconds?: number | null | undefined;
  readonly items: readonly SnapshotItem[];
};

/** One video of a snapshot. */
export type SnapshotVideoEntry = {
  readonly id: string;
  readonly title: string;
  readonly head: string;
  readonly chapters: readonly SnapshotChapterEntry[];
};

/** The snapshot that the metadata file of `aula build` has. */
export type Snapshot = {
  readonly aula: string;
  readonly videos: readonly SnapshotVideoEntry[];
};

/** The state of a chapter in a diff. */
export type DiffChapterState = "same" | "changed" | "new" | "removed";

/** One span of a paragraph: the same words, or the words that one side has. */
export type DiffSpan = {
  readonly text: string;
  readonly change?: "added" | "removed" | null | undefined;
};

/** One paragraph of narration in a diff. */
export type DiffParagraph = {
  readonly state: "same" | "changed" | "new" | "removed";
  readonly seconds?: number | null | undefined;
  readonly text: readonly DiffSpan[];
};

/** One chapter of a diff. A same chapter has only its id and its state. */
export type DiffChapter = {
  readonly id: string;
  readonly state: DiffChapterState;
  readonly seconds?: number | null | undefined;
  readonly narration?: boolean | null | undefined;
  readonly picture?: boolean | null | undefined;
  readonly paragraphs?: readonly DiffParagraph[] | null | undefined;
};

/** The state of a video in a diff. */
export type DiffVideoState = "same" | "changed" | "new" | "removed";

/** One video of a diff. A video in both snapshots has a head state (same or changed), whether
 * its whole head changed, and its chapters. */
export type DiffVideo = {
  readonly id: string;
  readonly state: DiffVideoState;
  readonly whole?: boolean | null | undefined;
  readonly head?: "same" | "changed" | null | undefined;
  readonly chapters?: readonly DiffChapter[] | null | undefined;
};

/** The output of `aula diff`. `aula` is non-null when the two snapshots are of different aula
 * versions. */
export type Diff = {
  readonly aula: { readonly from: string; readonly to: string } | null | undefined;
  readonly videos: readonly DiffVideo[];
};
