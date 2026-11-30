import { execFileSync, spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import type { Theme } from "@beff/lonim/text";
import { expect, test } from "vitest";

import type { FsCapability, RunnerCapability, SpawnCapability } from "./capabilities.ts";
import { guardFindings } from "./guard.ts";
import { findWorkspace } from "./project.ts";
import { chapterText, loadProjects } from "./runner.ts";

const theme: Theme = {
  background: "#101418",
  heading: "#FFFFFF",
  accent: "#E0B040",
  docked: "#808080",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

const scene = (heading: string, ...says: string[]): string =>
  [
    'import { defineScene } from "@beff/lonim";',
    `export default defineScene({ heading: ${JSON.stringify(heading)}, metaphor: "m" }, (s) => {`,
    ...says.flatMap((say) => ["  s.paragraph();", `  s.say(${JSON.stringify(say)});`, '  s.todo("x");']),
    "});",
    "",
  ].join("\n");

const entry = (...chapters: string[]): string =>
  [
    'import { defineProject } from "@beff/lonim";',
    ...chapters.map((c, i) => `import c${String(i)} from "./${c}";`),
    `export default [defineProject({ title: "T", article: "", chapters: [${chapters.map((_, i) => `c${String(i)}`).join(", ")}] })];`,
    "",
  ].join("\n");

test("the guard runs the text pass of the revision and matches chapters by heading", async () => {
  // Inside this package (in an ignored folder), so that the scenes resolve @beff/lonim.
  const cache = fileURLToPath(new URL("../.cache", import.meta.url));
  await fs.mkdir(cache, { recursive: true });
  const root = await fs.realpath(await fs.mkdtemp(path.join(cache, "guard-test-")));
  const write = async (file: string, text: string): Promise<void> => {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  };
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" });
  try {
    git("init", "-q");
    await write(
      "package.json",
      JSON.stringify({ type: "module", lonim: { entry: "index.ts", output: "out", theme: "x" } }),
    );
    await write("index.ts", entry("old/a.ts", "old/b.ts", "old/c.ts"));
    await write("old/a.ts", scene("A bank", "A bank owns loans."));
    await write("old/b.ts", scene("A run", "A run feeds itself.", "It ends."));
    await write("old/c.ts", scene("A court", "The court decides."));
    git("add", ".");
    git("commit", "-q", "-m", "chapters");
    git("tag", "before");
    // a.ts moves, b.ts changes its second paragraph, c.ts is gone and d.ts is new.
    await fs.rm(path.join(root, "old"), { recursive: true });
    await write("index.ts", entry("new/a.ts", "new/b.ts", "new/d.ts"));
    await write("new/a.ts", scene("A bank", "A bank owns loans."));
    await write("new/b.ts", scene("A run", "A run feeds itself.", "It ends there."));
    await write("new/d.ts", scene("A new chapter", "Words."));

    const workspace = await findWorkspace(Capabilities.create<FsCapability>({ fs }), root);
    const at = (ws: { root: string; entry: string; output: string }) => ({ ...ws, theme });
    const base = Capabilities.create<FsCapability | SpawnCapability>({ fs, spawn });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<RunnerCapability>({
        runner: {
          projects: () => loadProjects(base, at(workspace)),
          projectsAt: (other) => loadProjects(base, at(other)),
          chapterText: (project, index) => chapterText(base, at(workspace), project, index),
          buildChapter: () => Promise.reject(new Error("not in this test")),
        },
      }),
    );
    const [project] = await capabilities.runner.projects();
    if (project === undefined) throw new Error("no project");
    const findings = await guardFindings(capabilities, workspace, project, "before");
    // Vitest transforms the modules: their file names, not their lines, are the ones the CLI shows.
    expect(findings.map((d) => `${(d.location?.file ?? "").replace(/\?.*/, "")} ${d.message}`)).toEqual([
      'new/b.ts paragraph 2 differs from before: was "It ends.", now "It ends there."',
      'new/d.ts no chapter of before has the heading "A new chapter"',
      'index.ts the chapter "A court" of before is gone',
    ]);
    await expect(guardFindings(capabilities, workspace, project, "nope")).rejects.toThrow("nope: not a Git revision");
    expect((await fs.readdir(path.join(root, ".cache/lonim"))).length).toBe(0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
