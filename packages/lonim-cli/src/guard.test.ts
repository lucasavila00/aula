import { execFileSync, spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { defineScene } from "@beff/lonim";
import { expect, test } from "vitest";

import type { FsCapability, SpawnCapability } from "./capabilities.ts";
import { guardFindings } from "./guard.ts";
import type { Project } from "./project.ts";

const scene = (heading: string, say: string): string =>
  [
    `export default defineScene({ heading: ${JSON.stringify(heading)}, metaphor: "m" }, (s) => {`,
    "  s.paragraph();",
    `  s.say(${JSON.stringify(say)});`,
    "});",
    "",
  ].join("\n");

test("the guard matches chapters by heading, so a moved chapter still compares", async () => {
  const capabilities = Capabilities.create<FsCapability | SpawnCapability>({ fs, spawn });
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "lonim-guard-")));
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" });
  git("init", "-q");
  await fs.mkdir(path.join(root, "old"));
  await fs.writeFile(path.join(root, "old/a.ts"), scene("A bank", "A bank owns loans."));
  await fs.writeFile(path.join(root, "old/b.ts"), scene("A run", "A run feeds itself."));
  git("add", ".");
  git("commit", "-q", "-m", "chapters");
  git("tag", "before");
  await fs.mkdir(path.join(root, "new"));
  await fs.rename(path.join(root, "old/a.ts"), path.join(root, "new/a.ts"));
  await fs.writeFile(path.join(root, "new/b.ts"), scene("A run", "A run feeds on itself."));
  await fs.writeFile(path.join(root, "new/c.ts"), scene("A new chapter", "Words."));

  const chapter = (file: string, heading: string): Project["chapters"][number] => ({
    ...defineScene({ heading, metaphor: "m" }, () => {}),
    place: { file: path.join(root, file), line: 1, col: 1 },
  });
  const project: Project = {
    file: path.join(root, "new/index.ts"),
    folder: path.join(root, "new"),
    slug: "t",
    title: "T",
    article: "",
    storyboard: "",
    chapters: [chapter("new/a.ts", "A bank"), chapter("new/b.ts", "A run"), chapter("new/c.ts", "A new chapter")],
    names: [],
    output: path.join(root, "out"),
  };
  const workspace = { root, entry: "new/index.ts", output: "out", theme: "./theme.ts" };
  const findings = await guardFindings(capabilities, workspace, project, "before");
  expect(findings.map((d) => [d.location?.file, d.message])).toEqual([
    ["new/b.ts", 'paragraph 1 differs from before: was "A run feeds itself.", now "A run feeds on itself."'],
    ["new/c.ts", 'no chapter of before has the heading "A new chapter"'],
  ]);
  await expect(guardFindings(capabilities, workspace, project, "nope")).rejects.toThrow("nope: not a Git revision");
});
