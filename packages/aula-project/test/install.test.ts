// `aula install`: the planner in a temporary folder, with a file system that throws from every
// write function, and the runner in a dry run and a real run.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { Diagnostic } from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import type { Effect, RunCommandCapability, Step } from "../src/effects.ts";
import { install, packageManager, plan } from "../src/install.ts";

const realFs = { ...fs, existsSync, statSync, readFileSync };

const refused = (): never => {
  throw new Error("the planner writes nothing");
};

/** A file system that reads the real files and throws from every write function. */
const readOnly = Capabilities.create<FsCapability>({
  fs: {
    ...realFs,
    writeFile: refused,
    rename: refused,
    rm: refused,
    mkdir: refused,
    mkdtemp: refused,
    symlink: refused,
  },
});

/** The steps of a plan, in order. */
async function steps(planned: AsyncIterable<Step>): Promise<Step[]> {
  const all: Step[] = [];
  for await (const step of planned) all.push(step);
  return all;
}

const temp = () => fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-install-"));

const SKILLS = "node_modules/@beff/aula-method/skills";

/** Writes the skills of `@beff/aula-method` in `folder`, as an install does. */
async function writeSkills(folder: string): Promise<void> {
  for (const skill of ["aula-video", "aula-video-research"])
    await fs.mkdir(path.join(folder, SKILLS, skill), { recursive: true });
}

/** The two steps that add the packages with `manager` in `folder`. */
const packages = (folder: string, manager: string, verb: string, exact: string): Step[] =>
  [
    [verb, exact, "@beff/aula@0.40.0", "@beff/aula-cli@0.40.0", "@beff/aula-method@0.40.0"],
    [verb, "-D", "typescript", "@types/node"],
  ].map((args) => ({
    kind: "apply",
    effects: [{ kind: "run", command: manager, args, cwd: folder }],
    code: "install-failed",
    hint: "fix it and run npx -y @beff/aula-cli@latest install again",
  }));

/** The step that links `skill` into `skillFolder`, with `effects`. */
const linkStep = (skill: string, skillFolder: string, effects: readonly Effect[]): Step => ({
  kind: "apply",
  effects,
  code: "install-failed",
  hint: `read the skill at ${SKILLS}/${skill}/SKILL.md, or ask the person to allow writes to ${skillFolder} and run npx -y @beff/aula-cli@latest install again`,
});

/** The code, the message and the hint of each error. */
const failures = (failed: readonly Diagnostic[]) => failed.map(({ code, message, hint }) => ({ code, message, hint }));

test("an empty folder: two runs, a tsconfig.json and a wait for the skills", async () => {
  await using folder = await temp();
  const planned = await steps(plan(readOnly, folder.path, "0.40.0"));
  expect(planned).toEqual([
    ...packages(folder.path, "npm", "install", "--save-exact"),
    {
      kind: "apply",
      effects: [
        {
          kind: "write",
          file: path.join(folder.path, "tsconfig.json"),
          text: expect.stringContaining('"module": "nodenext"'),
        },
      ],
      code: "install-failed",
      hint: `ask the person to allow writes to ${folder.path}`,
    },
    {
      kind: "wait",
      does: `link each skill of ${SKILLS} into .claude/skills and .agents/skills`,
      failed: expect.objectContaining({
        code: "install-failed",
        message: expect.stringContaining(`cannot read the skills in ${SKILLS}: ENOENT`),
        hint: "@beff/aula-method is not installed: fix the errors above and run npx -y @beff/aula-cli@latest install again",
      }),
    },
  ]);
});

test("a folder with the skills and an old link: the link is removed and made again, the tsconfig.json is kept", async () => {
  await using folder = await temp();
  await writeSkills(folder.path);
  await fs.writeFile(path.join(folder.path, "tsconfig.json"), "{}\n");
  const old = path.join(folder.path, ".claude/skills/aula-video");
  await fs.mkdir(path.dirname(old), { recursive: true });
  await fs.symlink("../../somewhere", old);
  const link = (skillFolder: string, skill: string) => ({
    kind: "link" as const,
    at: path.join(folder.path, skillFolder, skill),
    target: path.join(folder.path, SKILLS, skill),
  });
  expect(await steps(plan(readOnly, folder.path, "0.40.0"))).toEqual([
    ...packages(folder.path, "npm", "install", "--save-exact"),
    linkStep("aula-video", ".claude/skills", [{ kind: "remove", path: old }, link(".claude/skills", "aula-video")]),
    linkStep("aula-video", ".agents/skills", [link(".agents/skills", "aula-video")]),
    linkStep("aula-video-research", ".claude/skills", [link(".claude/skills", "aula-video-research")]),
    linkStep("aula-video-research", ".agents/skills", [link(".agents/skills", "aula-video-research")]),
  ]);
});

test("a file or a folder at the path of a link is refused", async () => {
  await using folder = await temp();
  await writeSkills(folder.path);
  await fs.mkdir(path.join(folder.path, ".claude/skills/aula-video"), { recursive: true });
  await fs.mkdir(path.join(folder.path, ".agents/skills"), { recursive: true });
  await fs.writeFile(path.join(folder.path, ".agents/skills/aula-video-research"), "a file of the person\n");
  const planned = await steps(plan(readOnly, folder.path, "0.40.0"));
  expect(
    planned.flatMap((step) =>
      step.kind === "refuse" ? [{ code: step.failed.code, message: step.failed.message, hint: step.failed.hint }] : [],
    ),
  ).toEqual([
    {
      code: "install-failed",
      message: `cannot link .claude/skills/aula-video to ${SKILLS}/aula-video: .claude/skills/aula-video is a folder, not a link`,
      hint: "remove or rename .claude/skills/aula-video, then run npx -y @beff/aula-cli@latest install again",
    },
    {
      code: "install-failed",
      message: `cannot link .agents/skills/aula-video-research to ${SKILLS}/aula-video-research: .agents/skills/aula-video-research is a file, not a link`,
      hint: "remove or rename .agents/skills/aula-video-research, then run npx -y @beff/aula-cli@latest install again",
    },
  ]);
  expect(planned.filter((step) => step.kind === "apply")).toHaveLength(5);
});

test("the lockfile in the folder or a parent folder names the package manager", async () => {
  await using folder = await temp();
  const child = path.join(folder.path, "videos");
  await fs.mkdir(child);
  expect(packageManager(readOnly, child)).toBe("npm");
  for (const [lockfile, manager, verb, exact] of [
    ["package-lock.json", "npm", "install", "--save-exact"],
    ["bun.lockb", "bun", "add", "--exact"],
    ["bun.lock", "bun", "add", "--exact"],
    ["yarn.lock", "yarn", "add", "--exact"],
    ["pnpm-lock.yaml", "pnpm", "add", "--save-exact"],
  ] as const) {
    await fs.writeFile(path.join(folder.path, lockfile), "");
    expect(packageManager(readOnly, child)).toBe(manager);
    const planned = await steps(plan(readOnly, child, "0.40.0"));
    expect(planned.slice(0, 2)).toEqual(packages(child, manager, verb, exact));
  }
});

test("a folder at the path of a link gives the same errors in a dry run and a real run, and a dry run changes nothing", async () => {
  await using folder = await temp();
  await writeSkills(folder.path);
  await fs.mkdir(path.join(folder.path, ".claude/skills/aula-video"), { recursive: true });
  const calls: string[] = [];
  const capabilities = Capabilities.create<FsCapability | RunCommandCapability>({
    fs: {
      ...realFs,
      mkdir: async (at, options) => {
        calls.push(`mkdir ${String(at)}`);
        await fs.mkdir(at, options);
        return undefined;
      },
      writeFile: async (file, text) => {
        calls.push("writeFile");
        return fs.writeFile(file, text);
      },
      rm: async (at, options) => {
        calls.push(`rm ${String(at)}`);
        return fs.rm(at, options);
      },
      symlink: async (target, at, type) => {
        calls.push(`symlink ${String(at)}`);
        return fs.symlink(target, at, type);
      },
    },
    runCommand: async (command, args) => {
      calls.push(`${command} ${args.join(" ")}`);
      return 0;
    },
  });
  const dry = await install(capabilities, folder.path, "0.40.0", true);
  expect(calls).toEqual([]);
  expect(dry.lines).toContain(`would run npm install -D typescript @types/node`);
  const real = await install(capabilities, folder.path, "0.40.0", false);
  expect(calls).toContain(`symlink ${path.join(folder.path, ".agents/skills/aula-video")}`);
  expect(failures(real.failed)).toEqual(failures(dry.failed));
  expect(failures(dry.failed)).toEqual([
    {
      code: "install-failed",
      message: `cannot link .claude/skills/aula-video to ${SKILLS}/aula-video: .claude/skills/aula-video is a folder, not a link`,
      hint: "remove or rename .claude/skills/aula-video, then run npx -y @beff/aula-cli@latest install again",
    },
  ]);
});
