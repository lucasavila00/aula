// The job `changes` of CI (.github/workflows/ci.yml): it writes the jobs that the run runs to
// $GITHUB_OUTPUT. On a pull request, the jobs come from the paths that it changes: the checkout is
// the merge commit of the pull request, so `HEAD^1` is the base. On main, all the jobs run.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

import { ALL_JOBS, ciJobs } from "./ci-jobs.ts";
import { edges, FOLDERS, testFolders } from "./workspace-graph.ts";

const jobs =
  process.env.GITHUB_EVENT_NAME === "pull_request"
    ? ciJobs(
        execFileSync("git", ["diff", "--name-only", "HEAD^1", "HEAD"], { encoding: "utf8" })
          .split("\n")
          .filter((f) => f !== ""),
        FOLDERS,
        edges(),
        testFolders(),
      )
    : ALL_JOBS;
const lines = Object.entries(jobs).map(
  ([key, value]) => `${key}=${typeof value === "object" ? JSON.stringify(value) : String(value)}`,
);
console.log(lines.join("\n"));
const output = process.env.GITHUB_OUTPUT;
if (output == null) throw new Error("ci-changes.ts: no GITHUB_OUTPUT; it runs only as a step of CI");
appendFileSync(output, `${lines.join("\n")}\n`);
