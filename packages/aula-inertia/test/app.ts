// The small app of the tests: parsers from `b.Object` of `@beff/client`, and from the runtypes that Beff
// generates for the optional fields, the unions and the empty objects of a type.
import { b } from "@beff/client";
import {
  AnyOfConstsRuntype,
  AnyOfRuntype,
  buildParserFromRuntype,
  ConstRuntype,
  NeverRuntype,
  NullishRuntype,
  ObjectRuntype,
  OptionalFieldRuntype,
  TypeofRuntype,
} from "@beff/client/runtime";

import { type BeffParser, defineApp } from "../src/index.ts";

const HomeProps = b.Object({ title: b.String() });
const BranchProps = b.Object({ repository: b.String(), branch: b.String() });
const CommitsProps = b.Object({ repository: b.String(), branch: b.String(), offset: b.Number(), view: b.Any() });
const JobProps = b.Object({
  project: b.String(),
  commit: b.String(),
  kind: b.String(),
  n: b.Number(),
});
const ErrorProps = b.Object({ status: b.Number(), message: b.String() });

interface CommitsQuery {
  readonly offset?: number | null | undefined;
  readonly view?: "changes" | "videos" | null | undefined;
}

const text = new TypeofRuntype(undefined, "string");
const number = new TypeofRuntype(undefined, "number");
const nullish = [new NullishRuntype(undefined, "null"), new NullishRuntype(undefined, "undefined")];

const CommitsSearch: BeffParser<CommitsQuery> = buildParserFromRuntype(
  new ObjectRuntype(
    undefined,
    {
      offset: new OptionalFieldRuntype(new AnyOfRuntype(undefined, [...nullish, number])),
      view: new OptionalFieldRuntype(
        new AnyOfRuntype(undefined, [
          ...nullish,
          new ConstRuntype(undefined, "changes"),
          new ConstRuntype(undefined, "videos"),
        ]),
      ),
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
  repository: b.String(),
});
const RetryJob: BeffParser<{
  readonly codeMode: boolean;
  readonly n: number;
  readonly redirect: "build" | "commit";
}> = buildParserFromRuntype(
  new ObjectRuntype(
    undefined,
    {
      codeMode: new TypeofRuntype(undefined, "boolean"),
      n: number,
      redirect: new AnyOfConstsRuntype(undefined, ["build", "commit"]),
    },
    [],
  ),
  "RetryJob",
  false,
);
const Leave: BeffParser<Readonly<Record<string, never>>> = buildParserFromRuntype(
  new ObjectRuntype(undefined, {}, [{ key: text, value: new NeverRuntype(undefined) }]),
  "Leave",
  false,
);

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
  actions: { "/actions/draft/publish": PublishDraft, "/actions/job/retry": RetryJob, "/actions/leave": Leave },
});
