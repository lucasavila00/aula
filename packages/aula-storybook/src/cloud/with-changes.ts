// The pages with the changes that the server gives. Each file of `changes/` is an answer of the server: the test
// `crates/aula-cloud-bff/src/pages/tests/changes.rs` compares it, and `UPDATE_SNAPSHOTS=1 cargo test -p aula-cloud-bff changes`
// writes it. The parser of the page reads the page with its file, as the app does.
import {
  type BranchProps,
  type CommitProps,
  declaration,
  type VersionProps,
} from "../../../aula-cloud-client/src/generated/contract.ts";

const { Branch, Commit, Version } = declaration.components;

/** The changes of a file: the rest of the file is of another page. */
type OfFile = { readonly changes: object };

/** The page of a draft with the changes of `file`. */
export const draftWith = ({ changes }: OfFile, page: Omit<BranchProps, "changes">): BranchProps =>
  Branch.parse({ ...page, changes });
/** The page of a version with the changes of `file`. */
export const versionWith = ({ changes }: OfFile, page: Omit<VersionProps, "changes">): VersionProps =>
  Version.parse({ ...page, changes });
/** The page of a commit with the changes of `file`. */
export const commitWith = ({ changes }: OfFile, page: Omit<CommitProps, "changes">): CommitProps =>
  Commit.parse({ ...page, changes });
