// The packages of a repository (src/packages.ts), with real git, npm and tar in a temporary folder in
// place of the Container. The test of the whole build is packages/web-tests/tests/cloud.spec.ts.

import { spawn, spawnSync } from "node:child_process";
import { cp, link, mkdir, mkdtempDisposable, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";

import { expect, test } from "vitest";

import type { CommandContainer } from "../src/container.ts";
import { packagesKey, packPackages, unpackPackages } from "../src/packages.ts";

const IMAGE = "registry.example.com/base@sha256:1";

/** A Container whose commands are processes of this machine. */
const MACHINE: Pick<CommandContainer, "exec"> = {
  async exec(cmd, options) {
    const [command = "", ...args] = cmd;
    const child = spawn(command, args, { cwd: options?.cwd });
    if (options?.stdin !== "pipe") child.stdin.end();
    const out: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => out.push(chunk));
    const exitCode = new Promise<number>((resolve) => {
      child.on("close", (code) => {
        resolve(code ?? 137);
      });
    });
    const process = {
      stdin: Writable.toWeb(child.stdin),
      exitCode,
      output: async () => ({ exitCode: await exitCode, stdout: Buffer.concat(out) }),
      kill: (signal: number) => child.kill(signal),
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the part of ExecProcess that packages.ts uses
    return process as unknown as ExecProcess;
  },
};

function run(cwd: string, command: string, ...args: string[]): string {
  const done = spawnSync(command, args, { cwd, encoding: "utf8" });
  expect(done.status, `${command} ${args.join(" ")}\n${done.stdout}${done.stderr}`).toBe(0);
  return done.stdout;
}

const write = async (path: string, text: string): Promise<void> => {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, text);
};

const commit = (repository: string): void => {
  run(repository, "git", "add", ".");
  run(repository, "git", "-c", "user.name=a", "-c", "user.email=a@example.com", "commit", "-qm", "a commit");
};

/** A commit of `files` in a new repository in `folder`: its folder. */
async function repositoryIn(folder: string, files: Readonly<Record<string, string>>): Promise<string> {
  const repository = join(folder, "repository");
  for (const [path, text] of Object.entries(files)) await write(join(repository, path), text);
  run(repository, "git", "init", "-q");
  commit(repository);
  return repository;
}

/** The files of a repository with the workspace `kit`. The two use two versions of the command `tool`, so
 * npm makes two node_modules folders. */
const WORKSPACES = {
  "package.json": JSON.stringify({
    name: "videos",
    private: true,
    workspaces: ["kit"],
    dependencies: { tool: "file:vendor/tool-1.0.0.tgz" },
  }),
  "kit/package.json": JSON.stringify({
    name: "kit",
    version: "1.0.0",
    dependencies: { tool: "file:../vendor/tool-2.0.0.tgz" },
  }),
  ".gitignore": "node_modules/\n",
};

test("the archive has the node_modules of each workspace, and its tools run after the unpack", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-packages-"));
  const repository = await repositoryIn(temp.path, WORKSPACES);
  await mkdir(join(repository, "vendor"));
  for (const version of ["1.0.0", "2.0.0"]) {
    const tool = join(temp.path, `tool-${version}`);
    await write(join(tool, "package/package.json"), JSON.stringify({ name: "tool", version, bin: "tool.js" }));
    await write(join(tool, "package/tool.js"), `#!/usr/bin/env node\nconsole.log("tool ${version}");\n`);
    run(tool, "tar", "-czf", join(repository, `vendor/tool-${version}.tgz`), "package");
  }
  run(repository, "npm", "install", "--package-lock-only", "--offline", "--no-audit", "--no-fund");
  commit(repository);
  const clean = join(temp.path, "clean");
  await cp(repository, clean, { recursive: true });
  run(repository, "npm", "ci", "--offline", "--no-audit", "--no-fund");
  await link(join(repository, "node_modules/tool/tool.js"), join(repository, "node_modules/tool/same.js"));

  const file = await packPackages(MACHINE, repository);
  if (file == null) throw new Error("no tar");
  await using _stop = { [Symbol.asyncDispose]: () => rm(file.path) };
  const tar = await readFile(file.path);
  expect(tar.length).toBe(file.size);
  expect(run(temp.path, "sha256sum", file.path)).toBe(`${file.sha256}  ${file.path}\n`);
  await unpackPackages(MACHINE, clean, new Blob([tar]).stream());

  expect(run(clean, "node_modules/.bin/tool")).toBe("tool 1.0.0\n");
  expect(run(clean, "kit/node_modules/.bin/tool")).toBe("tool 2.0.0\n");
  expect(run(clean, "node", "-p", 'require("kit/package.json").version')).toBe("1.0.0\n");
  expect((await stat(join(clean, "node_modules/tool/same.js"))).nlink).toBe(2);
  // A tar that is cut between two files is a tar that passes: the error of the stream counts.
  const cut = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.error(new Error("the connection closed"));
    },
  });
  await expect(unpackPackages(MACHINE, clean, cut)).rejects.toThrow("tar");
});

test("the key changes with each file that npm ci reads, with the image and with the repository", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-packages-"));
  const repository = await repositoryIn(temp.path, WORKSPACES);
  const key = (name: string, image: string) => packagesKey(MACHINE, repository, name, image);
  const first = await key("finance", IMAGE);
  expect(first).toMatch(/^packages\/finance\/[0-9a-f]{64}\.tar$/);
  expect(await key("onboarding", IMAGE)).toBe(first?.replace("finance", "onboarding"));
  const keys = [first, await key("finance", "another image")];
  for (const [path, text] of [
    ["package-lock.json", "{}\n"],
    ["kit/package.json", "{}\n"],
    ["package.json", "{}\n"],
    [".npmrc", "omit=dev\n"],
  ] as const) {
    await write(join(repository, path), text);
    commit(repository);
    keys.push(await key("finance", IMAGE));
  }
  expect(new Set(keys).size).toBe(6);
  await write(join(repository, "index.ts"), "export {};\n");
  commit(repository);
  expect(await key("finance", IMAGE)).toBe(keys.at(-1));
});

test("a repository with its own install script has no key", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-packages-"));
  const repository = await repositoryIn(temp.path, WORKSPACES);
  await write(join(repository, "kit/package.json"), JSON.stringify({ name: "kit", scripts: { postinstall: "true" } }));
  commit(repository);
  expect(await packagesKey(MACHINE, repository, "finance", IMAGE)).toBeNull();
});

test("there is no tar when npm ci changed a file out of node_modules", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-packages-"));
  const repository = await repositoryIn(temp.path, WORKSPACES);
  await write(join(repository, "node_modules/tool/tool.js"), "");
  await write(join(repository, "made.txt"), "made by an install\n");
  expect(await packPackages(MACHINE, repository)).toBeNull();
});
