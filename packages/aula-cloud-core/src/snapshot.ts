// The snapshot of a build: a part of the metadata file of `aula build --json-metadata`.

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
