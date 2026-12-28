// The pages with code mode off, as the server gives them: with no detail of a build, no run, no commit and no hash.
import type {
  BranchesProps,
  BranchProps,
  Changes,
  Check,
  Revision,
  VersionProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";

const NO_HASH = { before: null, after: null };

/** `page` with code mode off. */
export const plain = <P extends Pick<BranchProps, "bar">>(page: P): P => ({
  ...page,
  bar: { ...page.bar, codeMode: false },
});

const plainCheck = (check: Check | null | undefined): Check | null | undefined =>
  check == null ? null : { state: check.state, detail: null };

const plainRevision = (revision: Revision): Revision => ({
  ...revision,
  check: plainCheck(revision.check),
  commit: null,
});

const plainChanges = (changes: Changes | null | undefined): Changes | null | undefined =>
  changes == null
    ? null
    : {
        ...changes,
        videos: changes.videos.map((video) => ({
          ...video,
          head: { ...video.head, ...NO_HASH },
          chapters: video.chapters.map((chapter) => ({ ...chapter, fingerprint: NO_HASH })),
        })),
      };

const NOTHING = { runs: [], commits: [], commitCount: 0, codeChanges: null } as const;

export const plainDraft = (page: BranchProps): BranchProps => ({
  ...plain(page),
  ...NOTHING,
  errors: [],
  newest: plainRevision(page.newest),
  older: page.older.map(plainRevision),
  changes: plainChanges(page.changes),
});

export const plainVersion = (page: VersionProps): VersionProps => ({
  ...plain(page),
  ...NOTHING,
  check: plainCheck(page.check),
  changes: plainChanges(page.changes),
});

export const plainDrafts = (page: BranchesProps): BranchesProps => ({
  ...plain(page),
  branches: page.branches.map((draft) => ({ ...draft, check: plainCheck(draft.check) })),
});
