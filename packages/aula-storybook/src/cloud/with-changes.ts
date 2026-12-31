// The pages with the changes that the server gives. They are the entries `test-data/*-changes.json` of aula-cloud-client,
// with each answer of the server by the name of its case. The test `src/pages/tests/changes.rs` of the crate aula-cloud-bff has
// the cases, and README.md says how to write the answers again. The parser of the page reads the page with its answer, as the app does.
import { type BranchProps, type CommitProps, declaration, type VersionProps } from "aula-cloud-client/contract";

const { Branch, Commit, Version } = declaration.components;

/** The changes of an answer: the rest of the answer is of another page. */
type Answer = { readonly changes: object };

/** The page of a draft with the changes of an answer. */
export const draftWith = ({ changes }: Answer, page: Omit<BranchProps, "changes">): BranchProps =>
  Branch.parse({ ...page, changes });
/** The page of a version with the changes of an answer. */
export const versionWith = ({ changes }: Answer, page: Omit<VersionProps, "changes">): VersionProps =>
  Version.parse({ ...page, changes });
/** The page of a commit with the changes of an answer. */
export const commitWith = ({ changes }: Answer, page: Omit<CommitProps, "changes">): CommitProps =>
  Commit.parse({ ...page, changes });
