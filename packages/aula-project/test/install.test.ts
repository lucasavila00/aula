// `aula install` in a temporary folder, with a fake package manager that writes the skills of
// `@beff/aula-method` as an install does, and a file system that refuses links in `.claude/`.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { install, packageManager, type RunCommandCapability } from "../src/install.ts";

const realFs = { ...fs, existsSync, statSync, readFileSync };

/** A fake package manager: it keeps each call and, on an `add` or `install` of the aula
 * packages, writes the skills of `@beff/aula-method` at the version that it was given. */
function fakeManager(exitCode: number) {
  const calls: string[] = [];
  const runCommand = async (command: string, args: readonly string[], cwd: string): Promise<number> => {
    calls.push(`${command} ${args.join(" ")}`);
    const method = args.find((arg) => arg.startsWith("@beff/aula-method@"));
    if (exitCode === 0 && method != null) {
      for (const skill of ["aula-video", "aula-video-research"]) {
        const folder = path.join(cwd, "node_modules", "@beff", "aula-method", "skills", skill);
        await fs.mkdir(folder, { recursive: true });
        await fs.writeFile(path.join(folder, "SKILL.md"), `${skill} ${method}\n`);
      }
    }
    return exitCode;
  };
  return { calls, runCommand };
}

const temp = () => fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-install-"));

test("an empty folder gets the packages with npm, a tsconfig.json and a link to each skill", async () => {
  await using folder = await temp();
  const manager = fakeManager(0);
  const capabilities = Capabilities.create<FsCapability | RunCommandCapability>({
    fs: realFs,
    runCommand: manager.runCommand,
  });
  const installed = await install(capabilities, folder.path, "0.40.0");
  expect(installed.failed).toEqual([]);
  expect(manager.calls).toEqual([
    "npm install --save-exact @beff/aula@0.40.0 @beff/aula-cli@0.40.0 @beff/aula-method@0.40.0",
    "npm install -D typescript @types/node",
  ]);
  expect(installed.done).toContain("wrote tsconfig.json");
  expect(JSON.parse(await fs.readFile(path.join(folder.path, "tsconfig.json"), "utf8"))).toHaveProperty(
    "compilerOptions.module",
    "nodenext",
  );
  for (const at of [".claude/skills", ".agents/skills"]) {
    for (const skill of ["aula-video", "aula-video-research"]) {
      const link = path.join(folder.path, at, skill);
      expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
      expect(await fs.readlink(link)).toBe(`../../node_modules/@beff/aula-method/skills/${skill}`);
      expect(await fs.readFile(path.join(link, "SKILL.md"), "utf8")).toBe(`${skill} @beff/aula-method@0.40.0\n`);
    }
  }
  // A second run updates: the links stay links and show the new skill, and the tsconfig.json is kept.
  const again = await install(capabilities, folder.path, "0.41.0");
  expect(again.failed).toEqual([]);
  expect(again.done).toContain("kept tsconfig.json");
  const link = path.join(folder.path, ".claude/skills/aula-video");
  expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
  expect(await fs.readFile(path.join(link, "SKILL.md"), "utf8")).toBe("aula-video @beff/aula-method@0.41.0\n");
});

test("a file or a folder at the path of a link is kept, and that link is an error", async () => {
  await using folder = await temp();
  const copy = path.join(folder.path, ".claude/skills/aula-video");
  await fs.mkdir(copy, { recursive: true });
  await fs.writeFile(path.join(copy, "SKILL.md"), "an old copy\n");
  const file = path.join(folder.path, ".agents/skills/aula-video-research");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, "a file of the person\n");
  const capabilities = Capabilities.create<FsCapability | RunCommandCapability>({
    fs: realFs,
    runCommand: fakeManager(0).runCommand,
  });
  const installed = await install(capabilities, folder.path, "0.40.0");
  expect(installed.failed.map(({ code, message, hint }) => ({ code, message, hint }))).toEqual([
    {
      code: "install-failed",
      message:
        "cannot link .claude/skills/aula-video to node_modules/@beff/aula-method/skills/aula-video: .claude/skills/aula-video is a folder, not a link",
      hint: "remove or rename .claude/skills/aula-video, then run npx -y @beff/aula-cli@latest install again",
    },
    {
      code: "install-failed",
      message:
        "cannot link .agents/skills/aula-video-research to node_modules/@beff/aula-method/skills/aula-video-research: .agents/skills/aula-video-research is a file, not a link",
      hint: "remove or rename .agents/skills/aula-video-research, then run npx -y @beff/aula-cli@latest install again",
    },
  ]);
  expect(await fs.readFile(path.join(copy, "SKILL.md"), "utf8")).toBe("an old copy\n");
  expect(await fs.readFile(file, "utf8")).toBe("a file of the person\n");
  expect(installed.done).toContain(
    "linked .agents/skills/aula-video to node_modules/@beff/aula-method/skills/aula-video",
  );
});

test("the lockfile in the folder or a parent folder names the package manager", async () => {
  await using folder = await temp();
  const files = Capabilities.create<FsCapability>({ fs: realFs });
  const child = path.join(folder.path, "videos");
  await fs.mkdir(child);
  expect(packageManager(files, child)).toBe("npm");
  for (const [lockfile, manager] of [
    ["bun.lockb", "bun"],
    ["yarn.lock", "yarn"],
    ["pnpm-lock.yaml", "pnpm"],
  ] as const) {
    await fs.writeFile(path.join(folder.path, lockfile), "");
    expect(packageManager(files, child)).toBe(manager);
  }
  const manager = fakeManager(0);
  const capabilities = Capabilities.create<FsCapability | RunCommandCapability>({
    fs: realFs,
    runCommand: manager.runCommand,
  });
  await install(capabilities, child, "0.40.0");
  expect(manager.calls).toEqual([
    "pnpm add --save-exact @beff/aula@0.40.0 @beff/aula-cli@0.40.0 @beff/aula-method@0.40.0",
    "pnpm add -D typescript @types/node",
  ]);
});

test("a folder that refuses links in .claude is an error for each of its links, and the other steps are done", async () => {
  await using folder = await temp();
  const refused = path.join(folder.path, ".claude");
  const capabilities = Capabilities.create<FsCapability | RunCommandCapability>({
    fs: {
      ...realFs,
      symlink: async (target, at, type) => {
        if (String(at).startsWith(refused)) throw new Error(`EACCES: permission denied, symlink '${String(at)}'`);
        return fs.symlink(target, at, type);
      },
    },
    runCommand: fakeManager(0).runCommand,
  });
  const installed = await install(capabilities, folder.path, "0.40.0");
  expect(installed.done).toEqual([
    "npm install --save-exact @beff/aula@0.40.0 @beff/aula-cli@0.40.0 @beff/aula-method@0.40.0",
    "npm install -D typescript @types/node",
    "wrote tsconfig.json",
    "linked .agents/skills/aula-video to node_modules/@beff/aula-method/skills/aula-video",
    "linked .agents/skills/aula-video-research to node_modules/@beff/aula-method/skills/aula-video-research",
  ]);
  expect(installed.failed.map(({ code, message, hint }) => ({ code, message, hint }))).toEqual([
    {
      code: "install-failed",
      message: `cannot link .claude/skills/aula-video to node_modules/@beff/aula-method/skills/aula-video: EACCES: permission denied, symlink '${refused}/skills/aula-video'`,
      hint: "read the skill at node_modules/@beff/aula-method/skills/aula-video/SKILL.md, or ask the person to allow writes to .claude/skills and run npx -y @beff/aula-cli@latest install again",
    },
    {
      code: "install-failed",
      message: `cannot link .claude/skills/aula-video-research to node_modules/@beff/aula-method/skills/aula-video-research: EACCES: permission denied, symlink '${refused}/skills/aula-video-research'`,
      hint: "read the skill at node_modules/@beff/aula-method/skills/aula-video-research/SKILL.md, or ask the person to allow writes to .claude/skills and run npx -y @beff/aula-cli@latest install again",
    },
  ]);
});

test("a package manager that fails or cannot start is an error, and the skills that are not there are an error", async () => {
  await using folder = await temp();
  const failing = Capabilities.create<FsCapability | RunCommandCapability>({
    fs: realFs,
    runCommand: fakeManager(1).runCommand,
  });
  const installed = await install(failing, folder.path, "0.40.0");
  expect(installed.done).toEqual(["wrote tsconfig.json"]);
  expect(installed.failed.map(({ message }) => message)).toEqual([
    "npm install --save-exact @beff/aula@0.40.0 @beff/aula-cli@0.40.0 @beff/aula-method@0.40.0 stopped with exit code 1",
    "npm install -D typescript @types/node stopped with exit code 1",
    expect.stringContaining("cannot read the skills in node_modules/@beff/aula-method/skills: ENOENT"),
  ]);
  const missing = Capabilities.create<FsCapability | RunCommandCapability>({
    fs: realFs,
    runCommand: () => Promise.reject(new Error("npm is not on the PATH")),
  });
  const [first] = (await install(missing, folder.path, "0.40.0")).failed;
  expect(first?.message).toBe(
    "cannot run npm install --save-exact @beff/aula@0.40.0 @beff/aula-cli@0.40.0 @beff/aula-method@0.40.0: npm is not on the PATH",
  );
});
