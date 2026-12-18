// `aula install`: the engine's plan in a temporary folder, with a file system that throws from
// every write function, and the runner in a dry run and a real run.
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { nodeEngine } from "@beff/aula/node";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import {
  type AssetsCapability,
  type Diagnostic,
  getEngineMemoized,
  type InstallStep,
  memoryStorage,
  type RunStorageCapability,
  type ShownEffect,
} from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import type { SpawnCapability } from "../src/effects.ts";
import { install } from "../src/install.ts";
import { fakeSpawn } from "./fake-spawn.ts";

const realFs = { ...fs, existsSync, lstatSync, readFileSync, readdirSync, statSync };

const tested = await nodeEngine();

/** The engine of the read-only tests lives as long as the file, as nodeEngine's does. */
const storage = memoryStorage();

const refused = (): never => {
  throw new Error("the planner writes nothing");
};

/** A file system that reads the real files and throws from every write function. */
const readOnly = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  assets: tested.assets,
  runStorage: storage,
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

/** The engine's plan of `aula install`, with the skills after the packages. */
async function plan(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  folder: string,
  version: string,
): Promise<InstallStep[]> {
  const engine = await getEngineMemoized(capabilities);
  return [...engine.install.installPackages(folder, version), ...engine.install.installSkills(folder)];
}

/** The package manager of the first run step of `folder`. */
async function packageManager(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  folder: string,
): Promise<string> {
  const engine = await getEngineMemoized(capabilities);
  const step = engine.install.installPackages(folder, "0.40.0")[0];
  if (step?.tag !== "apply") throw new Error("the plan has no package step");
  const effect = step.val.effects[0]?.effect;
  if (effect?.tag !== "run") throw new Error("the package step is not a run");
  return effect.val.command;
}

const temp = () => fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-install-"));

const SKILLS = "node_modules/@beff/aula-method/skills";

/** Writes the skills of `@beff/aula-method` in `folder`, as an install does. */
async function writeSkills(folder: string): Promise<void> {
  for (const skill of ["aula-video", "aula-video-research"])
    await fs.mkdir(path.join(folder, SKILLS, skill), { recursive: true });
}

/** The two steps that add the packages with `manager` in `folder`. */
const packages = (folder: string, manager: string, verb: string, exact: string): InstallStep[] =>
  [
    [verb, exact, "@beff/aula@0.40.0", "@beff/aula-cli@0.40.0", "@beff/aula-method@0.40.0"],
    [verb, "-D", "typescript", "@types/node"],
  ].map((args) => ({
    tag: "apply" as const,
    val: {
      effects: [
        {
          effect: { tag: "run" as const, val: { command: manager, args, cwd: folder } },
          text: `run ${[manager, ...args].join(" ")}`,
        },
      ],
      hint: "fix it and run npx -y @beff/aula-cli@latest install again",
    },
  }));

/** The effect that links `skill` into `skillFolder`, with its text. */
const linkEffect = (folder: string, skillFolder: string, skill: string): ShownEffect => ({
  effect: {
    tag: "link",
    val: [path.join(folder, skillFolder, skill), path.join(folder, SKILLS, skill)],
  },
  text: `link ${skillFolder}/${skill} to ${SKILLS}/${skill}`,
});

/** The effect that removes the old link of `skill` in `skillFolder`, with its text. */
const removeEffect = (folder: string, skillFolder: string, skill: string): ShownEffect => ({
  effect: { tag: "remove", val: path.join(folder, skillFolder, skill) },
  text: `remove ${skillFolder}/${skill}`,
});

/** The step that links `skill` into `skillFolder`, with `effects`. */
const linkStep = (skill: string, skillFolder: string, effects: ShownEffect[]): InstallStep => ({
  tag: "apply",
  val: {
    effects,
    hint: `read the skill at ${SKILLS}/${skill}/SKILL.md, or ask the person to allow writes to ${skillFolder} and run npx -y @beff/aula-cli@latest install again`,
  },
});

/** The code, the message and the hint of each error. */
const failures = (failed: readonly Diagnostic[]) => failed.map(({ code, message, hint }) => ({ code, message, hint }));

test("an empty folder: two runs, a tsconfig.json and a wait for the skills", async () => {
  await using folder = await temp();
  const planned = await plan(readOnly, folder.path, "0.40.0");
  expect(planned).toEqual([
    ...packages(folder.path, "npm", "install", "--save-exact"),
    {
      tag: "apply",
      val: {
        effects: [
          {
            effect: {
              tag: "write",
              val: [path.join(folder.path, "tsconfig.json"), expect.stringContaining('"module": "nodenext"')],
            },
            text: "write tsconfig.json",
          },
        ],
        hint: `ask the person to allow writes to ${folder.path}`,
      },
    },
    {
      tag: "wait",
      val: {
        does: `link each skill of ${SKILLS} into .claude/skills and .agents/skills`,
        failed: expect.objectContaining({
          code: "install-failed",
          message: expect.stringContaining(`cannot read the skills in ${SKILLS}: ENOENT`),
          hint: "@beff/aula-method is not installed: fix the errors above and run npx -y @beff/aula-cli@latest install again",
        }),
      },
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
  expect(await plan(readOnly, folder.path, "0.40.0")).toEqual([
    ...packages(folder.path, "npm", "install", "--save-exact"),
    linkStep("aula-video", ".claude/skills", [
      removeEffect(folder.path, ".claude/skills", "aula-video"),
      linkEffect(folder.path, ".claude/skills", "aula-video"),
    ]),
    linkStep("aula-video", ".agents/skills", [linkEffect(folder.path, ".agents/skills", "aula-video")]),
    linkStep("aula-video-research", ".claude/skills", [
      linkEffect(folder.path, ".claude/skills", "aula-video-research"),
    ]),
    linkStep("aula-video-research", ".agents/skills", [
      linkEffect(folder.path, ".agents/skills", "aula-video-research"),
    ]),
  ]);
});

test("a file or a folder at the path of a link is refused", async () => {
  await using folder = await temp();
  await writeSkills(folder.path);
  await fs.mkdir(path.join(folder.path, ".claude/skills/aula-video"), { recursive: true });
  await fs.mkdir(path.join(folder.path, ".agents/skills"), { recursive: true });
  await fs.writeFile(path.join(folder.path, ".agents/skills/aula-video-research"), "a file of the person\n");
  const planned = await plan(readOnly, folder.path, "0.40.0");
  expect(
    planned.flatMap((step) =>
      step.tag === "refuse" ? [{ code: step.val.code, message: step.val.message, hint: step.val.hint }] : [],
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
  expect(planned.filter((step) => step.tag === "apply")).toHaveLength(5);
});

test("the lockfile in the folder or a parent folder names the package manager", async () => {
  await using folder = await temp();
  const child = path.join(folder.path, "videos");
  await fs.mkdir(child);
  expect(await packageManager(readOnly, child)).toBe("npm");
  for (const [lockfile, manager, verb, exact] of [
    ["package-lock.json", "npm", "install", "--save-exact"],
    ["bun.lockb", "bun", "add", "--exact"],
    ["bun.lock", "bun", "add", "--exact"],
    ["yarn.lock", "yarn", "add", "--exact"],
    ["pnpm-lock.yaml", "pnpm", "add", "--save-exact"],
  ] as const) {
    await fs.writeFile(path.join(folder.path, lockfile), "");
    expect(await packageManager(readOnly, child)).toBe(manager);
    const planned = await plan(readOnly, child, "0.40.0");
    expect(planned.slice(0, 2)).toEqual(packages(child, manager, verb, exact));
  }
});

test("a folder at the path of a link gives the same errors in a dry run and a real run, and a dry run changes nothing", async () => {
  await using folder = await temp();
  await using testStorage = memoryStorage();
  await writeSkills(folder.path);
  await fs.mkdir(path.join(folder.path, ".claude/skills/aula-video"), { recursive: true });
  const calls: string[] = [];
  const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | SpawnCapability>({
    assets: tested.assets,
    runStorage: testStorage,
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
    spawn: fakeSpawn(calls, 0),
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
