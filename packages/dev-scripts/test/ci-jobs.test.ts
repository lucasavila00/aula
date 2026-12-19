// The jobs of CI that a change runs (ci-jobs.ts), on the real graph of the workspace.
import { expect, test } from "vitest";

import { ALL_JOBS, ciJobs, type CiJobs } from "../ci-jobs.ts";
import { edges, FOLDERS, testFolders } from "../workspace-graph.ts";

const EDGES = edges();
const WITH_TESTS = testFolders();
const NONE: CiJobs = { rust: false, lint: false, pack: false, roots: "", vitest: "", web: false, cloud: false };

test.each<[string, string[], CiJobs]>([
  ["the docs only", ["docs/adr/x.md", "README.md"], NONE],
  ["a crate", ["crates/aula-engine/src/lib.rs"], ALL_JOBS],
  ["CI", [".github/workflows/ci.yml"], ALL_JOBS],
  [
    "a shell that no other package uses",
    ["packages/aula-homepage/build.ts"],
    { ...NONE, lint: true, pack: true, vitest: "packages/aula-homepage/" },
  ],
  ["a package of the fixtures", ["packages/aula-method/METHOD.md"], { ...ALL_JOBS, rust: false, cloud: false }],
  ["a real video", ["projects/es/index.ts"], { ...NONE, lint: true, roots: "projects/es" }],
  ["a web test", ["packages/web-tests/tests/x.spec.ts"], { ...NONE, lint: true, pack: true, web: true }],
  [
    "aula-cloud",
    ["packages/aula-cloud/src/x.ts"],
    { ...NONE, lint: true, pack: true, vitest: "packages/aula-cloud/", web: true, cloud: true },
  ],
  [
    "a test of aula-cloud",
    ["packages/web-tests/tests/cloud.spec.ts"],
    { ...NONE, lint: true, pack: true, web: true, cloud: true },
  ],
  ["a path with no rule", ["new-folder/x.ts"], ALL_JOBS],
])("%s", (_, paths, jobs) => {
  expect(ciJobs(paths, FOLDERS, EDGES, WITH_TESTS)).toEqual(jobs);
});
