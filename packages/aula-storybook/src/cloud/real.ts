// The props of pages of the live aula-cloud install (project test123), in real/: the draft and
// version pages show the data of real work. The app trusts the props of the Worker (main.tsx of
// aula-cloud-client), and so do the stories. The Storybook has no copy of their repositories, so
// the stories of the code diff (code mode) use fixtures.ts.
//
// The install has one draft (published) and one version. draft-published and version-first are
// its pages, mapped to the props of this page shape: the author is the person who pushed, the time
// is the start of the build of the head, and the builds, commits and version come from its Builds,
// Pipeline and History pages. The other files are derived from them with the smallest change:
// draft-passed is the same draft before Publish (its 8 real commits), draft-building and
// draft-failed are that draft with its build running or failed, and version-later is a version 2
// that rewrites one line. `packages/dev-scripts/cloud-fixtures.ts` saves the pages again.
import type { BranchProps, VersionProps } from "aula-cloud-core";

import draftBuilding from "./real/draft-building.json" with { type: "json" };
import draftFailed from "./real/draft-failed.json" with { type: "json" };
import draftPassed from "./real/draft-passed.json" with { type: "json" };
import draftPublished from "./real/draft-published.json" with { type: "json" };
import versionFirst from "./real/version-first.json" with { type: "json" };
import versionLater from "./real/version-later.json" with { type: "json" };

/** Whether saved props have each field that the page reads first: a file of an older shape fails
 * the story, and the script saves it again. */
const has = <Props extends object>(props: object, fields: readonly (keyof Props)[]): props is Props =>
  fields.every((field) => field in props);

function branch(props: object): BranchProps {
  if (
    !has<BranchProps>(props, ["bar", "branch", "name", "author", "builds", "commits", "videos", "current", "changes"])
  ) {
    throw new Error("a draft page of real/ has an older shape: run cloud-fixtures.ts again");
  }
  if (
    props.changes != null &&
    props.changes.videos.some((video) => video.chapters.some((chapter) => !("paragraphs" in chapter)))
  ) {
    throw new Error("a draft page of real/ has an older Changes shape: run cloud-fixtures.ts again");
  }
  const changesFrom =
    "changesFrom" in props && typeof props.changesFrom === "string" ? props.changesFrom : "the published version";
  if ("site" in props && typeof props.site === "string") return { ...props, changesFrom };
  const repository = "repository" in props && typeof props.repository === "string" ? props.repository : "";
  const commit = "commit" in props && typeof props.commit === "string" ? props.commit : "";
  return { ...props, changesFrom, site: `/r/${repository}/@${commit}/` };
}

function version(props: object): VersionProps {
  if (!has<VersionProps>(props, ["bar", "version", "check", "videos", "changes"])) {
    throw new Error("a version page of real/ has an older shape: run cloud-fixtures.ts again");
  }
  if (
    props.changes != null &&
    props.changes.videos.some((video) => video.chapters.some((chapter) => !("paragraphs" in chapter)))
  ) {
    throw new Error("a version page of real/ has an older Changes shape: run cloud-fixtures.ts again");
  }
  return props;
}

export const realDraftBuilding = branch(draftBuilding);
export const realDraftPassed = branch(draftPassed);
export const realDraftFailed = branch(draftFailed);
export const realDraftPublished = branch(draftPublished);
export const realVersionFirst = version(versionFirst);
export const realVersionLater = version(versionLater);
