// `aula install` of a program is that of the Node CLI: this runs each case with the two, in the same
// folder, and compares stdout, stderr, the exit code and what is in the folder.
// `node compare-install.ts <program>`: the tests of crates/aula-cli give the aula program. The package
// managers are shell scripts, so nothing uses the network.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { LOCKFILES, SKILL_NAMES, SKILLS, withOldLink, withOwnSkills, writeSkills } from "./install-folders.ts";

const CLI = fileURLToPath(new URL("../../aula-cli/src/cli.ts", import.meta.url));

/** A package manager that writes its call on its two outputs and installs the skills. */
const INSTALLS = `#!/bin/sh
echo "$0 $* in $(pwd)"
echo "a warning of $0" >&2
/bin/mkdir -p ${SKILL_NAMES.map((name) => `${SKILLS}/${name}`).join(" ")}
`;

interface Case {
  name: string;
  /** Makes the folder of the install. */
  make: (folder: string) => Promise<unknown>;
  /** The script of the package manager, in place of `INSTALLS`. */
  script?: string | null | undefined;
  /** True: no package manager is on the PATH. */
  none?: boolean | null | undefined;
  mode?: number | null | undefined;
  args?: readonly string[] | null | undefined;
  /** The exit code of the install, and of the dry run. */
  code: number;
  dryCode?: number | null | undefined;
  /** A text that the output of the install has. */
  has: string;
}

const file =
  (name: string, text: string) =>
  async (folder: string): Promise<void> => {
    await fs.mkdir(path.dirname(path.join(folder, name)), { recursive: true });
    await fs.writeFile(path.join(folder, name), text);
  };
/** Makes the folder `name`, which nobody can write in. */
const closed =
  (name: string) =>
  async (folder: string): Promise<void> => {
    await writeSkills(folder);
    await fs.mkdir(path.join(folder, name), { recursive: true });
    await fs.chmod(path.join(folder, name), 0o555);
  };
const nothing = async (): Promise<void> => {};

const CASES: readonly Case[] = [
  { name: "a new folder", make: nothing, code: 0, has: "done: write tsconfig.json" },
  ...LOCKFILES.map(([lockfile, manager, verb, exact]) => ({
    name: `a folder with ${lockfile}`,
    make: file(lockfile, ""),
    code: 0,
    has: `done: run ${manager} ${verb} ${exact} @beff/aula@`,
  })),
  {
    name: "a folder of a repository, by its path",
    make: async (folder) => {
      await file("pnpm-lock.yaml", "")(folder);
      await fs.mkdir(path.join(folder, "videos"));
    },
    args: ["--repository", "videos"],
    code: 0,
    has: "done: run pnpm add",
  },
  {
    name: "a repository of another aula version, with an aula.json that does not parse",
    make: async (folder) => {
      await file("node_modules/@beff/aula/package.json", '{"version":"0.1.0"}')(folder);
      await file("aula.json", "{")(folder);
    },
    code: 0,
    has: "done: link",
  },
  { name: "an old link", make: withOldLink, code: 0, has: "done: remove .claude/skills/aula-video" },
  { name: "skills of the person", make: withOwnSkills, code: 1, dryCode: 1, has: "is a folder, not a link" },
  {
    name: "a package manager that fails",
    make: writeSkills,
    script: `${INSTALLS}exit 3\n`,
    code: 1,
    has: "it stopped with exit code 3",
  },
  {
    name: "a package manager that a signal stops",
    make: nothing,
    script: "#!/bin/sh\nkill -9 $$\n",
    code: 1,
    has: "it stopped with exit code 1",
  },
  { name: "no package manager", make: nothing, none: true, code: 1, has: "npm is not on the PATH" },
  { name: "a package manager that does not run", make: nothing, mode: 0o644, code: 1, has: "cannot run npm: spawn" },
  { name: "a folder that is not there", make: nothing, args: ["--repository", "none"], code: 1, has: "error" },
  { name: "a file in place of the skills", make: file(SKILLS, ""), code: 1, has: "ENOENT" },
  {
    name: "files in place of the folders of the links",
    make: async (folder) => {
      await writeSkills(folder);
      await file(".claude", "")(folder);
      await file(".agents/skills", "")(folder);
    },
    code: 1,
    has: "mkdir",
  },
  { name: "folders of links that are closed", make: closed(".claude/skills"), code: 1, has: "EACCES" },
  { name: "a closed folder above the links", make: closed(".agents"), code: 1, has: "EACCES" },
  {
    name: "an old link in a closed folder",
    make: async (folder) => {
      await withOldLink(folder);
      await closed(".claude/skills")(folder);
    },
    code: 1,
    has: "unlink",
  },
  { name: "a closed folder", make: closed("."), code: 1, has: "tsconfig.json: EACCES" },
];

/** What is under `folder`: the text of each file, the target of each link, and the folders. */
async function treeOf(folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const entry of await fs.readdir(folder, { recursive: true, withFileTypes: true })) {
    const at = path.join(entry.parentPath, entry.name);
    const name = path.relative(folder, at);
    if (entry.isSymbolicLink()) found[name] = `link to ${await fs.readlink(at)}`;
    else found[name] = entry.isDirectory() ? "a folder" : await fs.readFile(at, "utf8");
  }
  return found;
}

/** Opens each folder of `folder`, so that it can be removed. */
async function open(folder: string): Promise<void> {
  await fs.chmod(folder, 0o755);
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) await open(path.join(folder, entry.name));
  }
}

const [program] = process.argv.slice(2);
if (program == null) throw new Error("usage: node compare-install.ts <program>");
await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-install-"));
const folder = path.join(work.path, "repository");
const bin = path.join(work.path, "bin");

/** Runs `command` in the folder of `one`, made new. */
async function ran(one: Case, command: readonly [string, ...string[]], more: readonly string[]) {
  await fs.mkdir(folder);
  await one.make(folder);
  await fs.mkdir(bin);
  if (one.none !== true) {
    for (const manager of new Set(LOCKFILES.map(([, name]) => name)))
      await fs.writeFile(path.join(bin, manager), one.script ?? INSTALLS, { mode: one.mode ?? 0o755 });
  }
  const before = await treeOf(folder);
  const [first, ...given] = command;
  const { status, stdout, stderr } = spawnSync(first, [...given, "install", ...(one.args ?? []), ...more], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, PATH: bin },
  });
  const after = await treeOf(folder);
  await open(folder);
  await fs.rm(folder, { recursive: true });
  await fs.rm(bin, { recursive: true });
  return { before, result: { name: `${one.name} ${more.join()}`, code: status, stdout, stderr, after } };
}

for (const one of CASES) {
  for (const more of [[], ["--dry-run"]]) {
    const { before, result: expected } = await ran(one, [process.execPath, CLI], more);
    const dry = more.length > 0;
    assert.equal(expected.code, dry ? (one.dryCode ?? 0) : one.code, JSON.stringify(expected));
    if (dry) assert.deepEqual(expected.after, before);
    else assert.ok((expected.stdout + expected.stderr).includes(one.has), JSON.stringify(expected));
    assert.deepEqual((await ran(one, [program], more)).result, expected);
  }
}

/** The signal that ends `command` when the terminal sends `signal` to it and to its package manager. */
async function stoppedBy(command: readonly [string, ...string[]], signal: NodeJS.Signals): Promise<unknown> {
  await fs.mkdir(folder);
  await fs.mkdir(bin);
  await fs.writeFile(path.join(bin, "npm"), "#!/bin/sh\necho started\nexec /bin/sleep 60\n", { mode: 0o755 });
  const [first, ...given] = command;
  const child = spawn(first, [...given, "install"], {
    cwd: folder,
    detached: true,
    env: { ...process.env, PATH: bin },
    stdio: ["ignore", "pipe", "ignore"],
  });
  // The output closes when the last process that has it ends: the package manager too.
  const ends = once(child, "close", { signal: AbortSignal.timeout(30_000) });
  await once(child.stdout, "data");
  if (child.pid == null) throw new Error("the program did not start");
  process.kill(-child.pid, signal);
  const [, ended]: unknown[] = await ends;
  await fs.rm(folder, { recursive: true });
  await fs.rm(bin, { recursive: true });
  return ended;
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  assert.equal(await stoppedBy([process.execPath, CLI], signal), signal);
  assert.equal(await stoppedBy([program], signal), signal);
}
console.log("aula install gives the output, the files and the exit code of the Node CLI");
