// The small app of the tests: parsers from `b.Object` of `@beff/client`, and from the runtypes that Beff
// generates for an optional field.
import { b } from "@beff/client";
import {
  AnyOfRuntype,
  buildParserFromRuntype,
  NullishRuntype,
  ObjectRuntype,
  OptionalFieldRuntype,
  TypeofRuntype,
} from "@beff/client/runtime";

import { type BeffParser, defineApp } from "../src/index.ts";

const HomeProps = b.Object({ title: b.String() });
const BranchProps = b.Object({ project: b.String(), branch: b.String() });
const CommitsProps = b.Object({ project: b.String(), branch: b.String(), offset: b.Number() });
const JobProps = b.Object({
  project: b.String(),
  commit: b.String(),
  kind: b.String(),
  n: b.Number(),
});
const ErrorProps = b.Object({ status: b.Number(), message: b.String() });

interface CommitsQuery {
  readonly offset?: number | null | undefined;
}

const number = new TypeofRuntype(undefined, "number");
const nullish = [new NullishRuntype(undefined, "null"), new NullishRuntype(undefined, "undefined")];

const CommitsSearch: BeffParser<CommitsQuery> = buildParserFromRuntype(
  new ObjectRuntype(
    undefined,
    {
      offset: new OptionalFieldRuntype(new AnyOfRuntype(undefined, [...nullish, number])),
    },
    [],
  ),
  "CommitsSearch",
  false,
);
const JobParams = b.Object({
  project: b.String(),
  commit: b.String(),
  kind: b.String(),
  n: b.Number(),
});
// Beff generates the fields of a type in the order of their names.
const PublishDraft = b.Object({
  branch: b.String(),
  commit: b.String(),
  project: b.String(),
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
    "/projects/{project}/drafts/{...branch}": { component: "Branch" },
    "/projects/{project}/commits/{...branch}": { component: "Commits", search: CommitsSearch },
    "/projects/{project}/jobs/{commit}/{kind}/{n}": { component: "Job", params: JobParams },
    "/r/{project}/{video}/": { component: "Branch" },
    "/r/{project}/@{commit}/{video}/": { component: "Branch" },
    "/git/{project}.git": { component: "Branch" },
  },
  actions: { "/actions/draft/publish": PublishDraft },
});
