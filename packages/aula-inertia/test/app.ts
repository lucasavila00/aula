// The small app of the tests: parsers from `b.Object` of `@beff/client`.
import { b, buntyped } from "@beff/client";

import { defineApp } from "../src/index.ts";

const HomeProps = b.Object({ title: b.String() });
const BranchProps = b.Object({ repository: b.String(), branch: b.String() });
const CommitsProps = b.Object({ repository: b.String(), branch: b.String(), offset: b.Number() });
const JobProps = b.Object({
  project: b.String(),
  commit: b.String(),
  kind: b.String(),
  n: b.Number(),
});
const ErrorProps = b.Object({ status: b.Number(), message: b.String() });
const CommitsSearch = b.Object({ offset: buntyped.Union(b.Number(), b.Undefined()) });
const JobParams = b.Object({
  project: b.String(),
  commit: b.String(),
  kind: b.String(),
  n: b.Number(),
});
const PublishDraft = b.Object({
  repository: b.String(),
  branch: b.String(),
  commit: b.String(),
});

export const app = defineApp({
  components: {
    Home: HomeProps,
    Branch: BranchProps,
    Commits: CommitsProps,
    Job: JobProps,
    Error: ErrorProps,
  },
  pages: {
    "/": { component: "Home" },
    "/projects/{repository}/drafts/{...branch}": { component: "Branch" },
    "/projects/{repository}/commits/{...branch}": { component: "Commits", search: CommitsSearch },
    "/repositories/{project}/jobs/{commit}/{kind}/{n}": { component: "Job", params: JobParams },
  },
  actions: { "/actions/draft/publish": PublishDraft },
});
