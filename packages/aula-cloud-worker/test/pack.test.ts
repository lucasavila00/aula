// The commits that the guard reads from the pack of a push: git's own packs, with deltas by offset
// and by id, give the parents of each commit as `git rev-list --parents` does.

import { execFileSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { packCommits } from "../src/pack.ts";

const git = (dir: string, args: readonly string[], input?: string | Uint8Array | null | undefined): Buffer =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    cwd: dir,
    ...(input == null ? {} : { input }),
  });

test("the parents of each commit of a pack, with deltas by offset and by id", async () => {
  await using dir = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-pack-"));
  const repo = dir.path;
  git(repo, ["init", "-q", "-b", "main"]);
  const lines = Array.from({ length: 400 }, (_, at) => `line ${String(at)} of the script of the video`);
  for (let at = 0; at < 4; at += 1) {
    lines[at * 50] = `changed ${String(at)}`;
    await fs.writeFile(path.join(repo, "script.txt"), lines.join("\n"));
    git(repo, ["add", "."]);
    git(repo, ["commit", "-q", "-m", `step ${String(at)}`]);
  }
  git(repo, ["switch", "-q", "-c", "side", "HEAD~2"]);
  await fs.writeFile(path.join(repo, "other.txt"), "the other draft");
  git(repo, ["add", "."]);
  git(repo, ["commit", "-q", "-m", "side"]);
  git(repo, ["merge", "-q", "--no-edit", "main"]);
  const expected = new Map(
    git(repo, ["rev-list", "--parents", "HEAD"])
      .toString()
      .trim()
      .split("\n")
      .map((line) => {
        const [commit = "", ...parents] = line.split(" ");
        return [commit, parents] as const;
      }),
  );
  for (const flags of [["--delta-base-offset"], []]) {
    const pack = git(repo, ["pack-objects", "--stdout", "--revs", "--window=50", ...flags], "HEAD\n");
    const commits = await packCommits(new Uint8Array(pack));
    expect(new Map([...commits].map(([commit, parsed]) => [commit, parsed.parents]))).toEqual(expected);
    for (const parsed of commits.values()) {
      expect(parsed.committer).toBe("t@t");
      expect(parsed.subject).not.toBe("");
    }
  }
  const head = git(repo, ["rev-parse", "HEAD"]).toString().trim();
  const parents = expected.get(head) ?? [];
  const thin = git(repo, ["pack-objects", "--stdout", "--revs", "--thin"], `HEAD\n^${parents[0] ?? ""}\n`);
  expect([...(await packCommits(new Uint8Array(thin))).keys()]).toContain(head);
  expect(await packCommits(new Uint8Array(0))).toEqual(new Map());
});
