// The snapshot of a build (`aula check --snapshot`) and the diff of a branch (`aula diff`), as
// aula-cloud stores them in R2 and renders them. The Worker validates the JSON of the Container
// with Beff before it stores it: it is user input.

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
  readonly items: readonly SnapshotItem[];
};

/** One video of a snapshot. */
export type SnapshotVideoEntry = {
  readonly id: string;
  readonly title: string;
  readonly head: string;
  readonly chapters: readonly SnapshotChapterEntry[];
};

/** The snapshot that `aula check --snapshot` writes. */
export type Snapshot = {
  readonly aula: string;
  readonly videos: readonly SnapshotVideoEntry[];
};

/** The state of a chapter in a diff. */
export type DiffChapterState = "same" | "changed" | "new" | "removed";

/** One chapter of a diff. A changed chapter has a timeline line diff, or null when its items are
 * equal. */
export type DiffChapter = {
  readonly id: string;
  readonly state: DiffChapterState;
  readonly timeline?: string | null | undefined;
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

/** The stored diff of a branch commit: the output of `aula diff` and its base commit, null when
 * the repository has no main. */
export type StoredDiff = Diff & { readonly base: string | null | undefined };
