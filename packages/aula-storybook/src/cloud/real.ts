// The props of pages of a live aula-cloud install, as `packages/dev-scripts/cloud-fixtures.ts`
// saved them in real/: the draft and version pages show the data of real work. The app trusts the
// props of the Worker (main.tsx of aula-cloud-client), and so do the stories. The Storybook has no
// copy of their repositories, so the stories of the code diff (developer mode) use fixtures.ts.
// Until a signed-in person runs the script on the live install, real/ holds props that were written
// by hand in the shape of those pages (#2236).
import type { BranchProps, VersionProps } from "aula-cloud-core";

import draftBuilding from "./real/draft-building.json" with { type: "json" };
import draftFailed from "./real/draft-failed.json" with { type: "json" };
import draftManyCommits from "./real/draft-many-commits.json" with { type: "json" };
import draftPassed from "./real/draft-passed.json" with { type: "json" };
import draftPublished from "./real/draft-published.json" with { type: "json" };
import versionFirst from "./real/version-first.json" with { type: "json" };
import versionLater from "./real/version-later.json" with { type: "json" };

/** Whether saved props have each field that the page reads first: a file of an older shape fails
 * the story, and the script saves it again. */
const has = <Props extends object>(props: object, fields: readonly (keyof Props)[]): props is Props =>
  fields.every((field) => field in props);

function branch(props: object): BranchProps {
  if (!has<BranchProps>(props, ["bar", "branch", "author", "builds", "commits", "videos"])) {
    throw new Error("a draft page of real/ has an older shape: run cloud-fixtures.ts again");
  }
  return props;
}

function version(props: object): VersionProps {
  if (!has<VersionProps>(props, ["bar", "version", "check", "videos"])) {
    throw new Error("a version page of real/ has an older shape: run cloud-fixtures.ts again");
  }
  return props;
}

export const realDraftBuilding = branch(draftBuilding);
export const realDraftPassed = branch(draftPassed);
export const realDraftFailed = branch(draftFailed);
export const realDraftPublished = branch(draftPublished);
export const realDraftManyCommits = branch(draftManyCommits);
export const realVersionFirst = version(versionFirst);
export const realVersionLater = version(versionLater);
