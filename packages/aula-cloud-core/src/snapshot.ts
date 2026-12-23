// The snapshot of a build: a part of the metadata file of `aula build --json-metadata`.

/** One item of a snapshot. */
type SnapshotItem = {
  readonly kind: string;
  readonly seconds?: number | null | undefined;
  readonly text: string;
  readonly timing?: string | null | undefined;
};

/** One chapter of a snapshot. */
type SnapshotChapterEntry = {
  readonly id: string;
  readonly heading: string;
  readonly fingerprint: string;
  readonly picture: string;
  readonly seconds?: number | null | undefined;
  readonly items: readonly SnapshotItem[];
};

/** One video of a snapshot. */
type SnapshotVideoEntry = {
  readonly id: string;
  readonly title: string;
  readonly head: string;
  /** The length of its title card. A snapshot of an older aula has none. */
  readonly titleSeconds?: number | null | undefined;
  readonly chapters: readonly SnapshotChapterEntry[];
};

/** The snapshot that the metadata file of `aula build` has. */
export type Snapshot = {
  readonly aula: string;
  readonly videos: readonly SnapshotVideoEntry[];
};
