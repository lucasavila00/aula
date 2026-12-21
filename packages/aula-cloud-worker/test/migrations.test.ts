// The migration files of @beff/aula-cloud (ADR 42) against the files of the last release, which git
// has at the newest tag `v*`.

import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

import { expect, test } from "vitest";

import { draftName } from "../src/drafts.ts";
import { codeModeOf } from "../src/preferences.ts";
import { limitMcpRequest } from "../src/rate.ts";
import { archivedRepository, pipelineOf, stepsOf } from "../src/records.ts";
import { repositoryNames } from "../src/repository-names.ts";
import { bindingsOf, clockAt, NOW } from "./capabilities.ts";
import { d1Of, MIGRATIONS, migrations } from "./d1.ts";

const git = (...args: string[]): string => execFileSync("git", args, { cwd: MIGRATIONS, encoding: "utf8" });

/** The migration files of the last release: the name and the SQL of each. */
function released(): [name: string, sql: string][] {
  const tag = git("tag", "--list", "v*", "--sort=-v:refname").split("\n")[0];
  if (tag == null || tag === "") throw new Error("this checkout has no release tag: run git fetch --tags");
  const names = git("ls-tree", "--name-only", tag, "./").split("\n");
  return names.filter((name) => name !== "").map((name) => [name, git("show", `${tag}:./${name}`)]);
}

test("a released migration file does not change", () => {
  expect(Object.fromEntries(migrations())).toMatchObject(Object.fromEntries(released()));
});

test("the Worker reads the rows that an install had before the new migration files", async () => {
  const sqlite = new DatabaseSync(":memory:");
  const all = migrations();
  // With no released file, the rows are in the tables of all the files.
  const before = released().length === 0 ? all.length : released().length;
  for (const [, sql] of all.slice(0, before)) sqlite.exec(sql);
  sqlite.exec(`
    INSERT INTO pipelines (id, kind, repository, branch, "commit", n, state, created_at)
      VALUES ('finance@a/build/1', 'build', 'finance', 'ana', 'a', 1, 'accepted', '2026-12-19T13:20:00.000Z');
    INSERT INTO pipeline_steps (pipeline, position, step, state) VALUES ('finance@a/build/1', 0, 'site', 'waiting');
    INSERT INTO archived_repositories (repository, archived_by, archived_at)
      VALUES ('finance', 'ana@acme.com', '2026-12-19T13:20:00.000Z');
    INSERT INTO repository_names (repository, name) VALUES ('finance', 'Finance');
    INSERT INTO drafts (repository, branch, name) VALUES ('finance', 'ana', 'The intro');
    INSERT INTO preferences ("user", code_mode) VALUES ('ana@acme.com', 1);
    INSERT INTO starts (kind, person, at) VALUES ('tool', 'ana@acme.com', ${String(NOW)});
  `);
  for (const [, sql] of all.slice(before)) sqlite.exec(sql);

  const bag = {
    ...clockAt(() => NOW),
    ...bindingsOf({ DB: d1Of(sqlite, async () => {}), TOOL_CALLS_PER_PERSON_PER_HOUR: 1 }),
  };
  expect(await pipelineOf(bag, "finance@a/build/1")).toMatchObject({ repository: "finance", state: "accepted" });
  expect(await stepsOf(bag, "finance@a/build/1")).toMatchObject([{ step: "site", state: "waiting" }]);
  expect(await archivedRepository(bag, "finance")).toMatchObject({ archived_by: "ana@acme.com" });
  expect(await repositoryNames(bag)).toEqual(new Map([["finance", "Finance"]]));
  expect(await draftName(bag, "finance", "ana")).toBe("The intro");
  expect(await codeModeOf(bag, "ana@acme.com")).toBe(true);
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list", arguments: {} } };
  const request = new Request("https://videos.example.com/mcp", { method: "POST", body: JSON.stringify(call) });
  expect((await limitMcpRequest(bag, "ana@acme.com", request))?.status).toBe(429);
});
