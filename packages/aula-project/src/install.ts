// `aula install`: installs and updates aula in a folder. It adds the three aula packages at the
// version of the running CLI with the package manager of the lockfile, writes a tsconfig.json when
// there is none, and links the skills of `@beff/aula-method` into `.claude/skills/` and
// `.agents/skills/`. npm is the only source of the skills: a link changes with the package.
//
// Each step runs, also after a step that failed. The result has the steps that were done and an
// error for each step that failed, with what to do next: an agent in a sandbox that cannot write
// `.claude/` reads it and tells the person.

import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { type Diagnostic, error } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { attempt } from "./pool.ts";

/** The command that installs and updates aula. */
export const INSTALL_COMMAND = "npx -y @beff/aula-cli@latest install";

/** Runs `command` with `args` in the folder `cwd`, with its output on the output of this process:
 * its exit code. It rejects when the command cannot start. */
export type RunCommandCapability = Capability<
  "runCommand",
  (command: string, args: readonly string[], cwd: string) => Promise<number>
>;

/** The package managers, by the name of their lockfile. */
const LOCKFILES = [
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["package-lock.json", "npm"],
] as const;

type PackageManager = (typeof LOCKFILES)[number][1];

/** The folders that get a link to each skill. */
const SKILL_FOLDERS = [".claude/skills", ".agents/skills"] as const;

/** The folder of the skills, from the folder of the install. */
const SKILLS = "node_modules/@beff/aula-method/skills";

/** The tsconfig.json of a new folder. */
const TSCONFIG = {
  compilerOptions: {
    module: "nodenext",
    target: "es2024",
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    types: ["node"],
  },
};

/** What `install` did: a line for each step that was done, and an error for each step that failed. */
export interface Installed {
  readonly done: readonly string[];
  readonly failed: readonly Diagnostic[];
}

/** The package manager of the first lockfile from `folder` upwards: npm when there is none. */
export function packageManager(capabilities: Capabilities<FsCapability>, folder: string): PackageManager {
  for (let dir = path.resolve(folder); ;) {
    const found = LOCKFILES.find(([file]) => capabilities.fs.existsSync(path.join(dir, file)));
    if (found != null) return found[1];
    const parent = path.dirname(dir);
    if (parent === dir) return "npm";
    dir = parent;
  }
}

/** Makes `at` a link to the folder `target`, with a relative path, in place of the link that is
 * there. */
async function link(capabilities: Capabilities<FsCapability>, at: string, target: string): Promise<void> {
  await capabilities.fs.mkdir(path.dirname(at), { recursive: true });
  await capabilities.fs.rm(at, { force: true });
  await capabilities.fs.symlink(path.relative(path.dirname(at), target), at, "dir");
}

/** The flag that saves the exact version, for each package manager. */
const EXACT: Readonly<Record<PackageManager, string>> = {
  npm: "--save-exact",
  pnpm: "--save-exact",
  yarn: "--exact",
  bun: "--exact",
};

const failure = (message: string, hint: string): Diagnostic => error(message, { code: "install-failed", hint });

/** Installs aula at `version` (the version of the running CLI) in `folder`. */
export async function install(
  capabilities: Capabilities<FsCapability | RunCommandCapability>,
  folder: string,
  version: string,
): Promise<Installed> {
  const done: string[] = [];
  const failed: Diagnostic[] = [];
  const manager = packageManager(capabilities, folder);
  const verb = manager === "npm" ? "install" : "add";
  const again = `fix it and run ${INSTALL_COMMAND} again`;
  for (const args of [
    [
      verb,
      EXACT[manager],
      ...["@beff/aula", "@beff/aula-cli", "@beff/aula-method"].map((name) => `${name}@${version}`),
    ],
    [verb, "-D", "typescript", "@types/node"],
  ]) {
    const line = `${manager} ${args.join(" ")}`;
    const ran = await attempt(capabilities.runCommand(manager, args, folder));
    if (ran._tag === "Left") failed.push(failure(`cannot run ${line}: ${ran.left.message}`, again));
    else if (ran.right === 0) done.push(line);
    else
      failed.push(
        failure(`${line} stopped with exit code ${ran.right}`, `its output above gives the reason: ${again}`),
      );
  }
  const tsconfig = path.join(folder, "tsconfig.json");
  if (capabilities.fs.existsSync(tsconfig)) done.push("kept tsconfig.json");
  else {
    const wrote = await attempt(capabilities.fs.writeFile(tsconfig, `${JSON.stringify(TSCONFIG, null, 2)}\n`));
    if (wrote._tag === "Right") done.push("wrote tsconfig.json");
    else
      failed.push(
        failure(`cannot write tsconfig.json: ${wrote.left.message}`, `ask the person to allow writes to ${folder}`),
      );
  }
  const read = await attempt(capabilities.fs.readdir(path.join(folder, SKILLS), { withFileTypes: true }));
  if (read._tag === "Left") {
    failed.push(
      failure(
        `cannot read the skills in ${SKILLS}: ${read.left.message}`,
        `@beff/aula-method is not installed: fix the errors above and run ${INSTALL_COMMAND} again`,
      ),
    );
    return { done, failed };
  }
  for (const skill of read.right.filter((entry) => entry.isDirectory()).map((entry) => entry.name)) {
    for (const skillFolder of SKILL_FOLDERS) {
      const name = `${skillFolder}/${skill}`;
      const at = path.join(folder, skillFolder, skill);
      // A file or a folder of the person is never removed: only a link is replaced.
      const there = await attempt(capabilities.fs.lstat(at));
      if (there._tag === "Right" && !there.right.isSymbolicLink()) {
        const kind = there.right.isDirectory() ? "a folder" : "a file";
        failed.push(
          failure(
            `cannot link ${name} to ${SKILLS}/${skill}: ${name} is ${kind}, not a link`,
            `remove or rename ${name}, then run ${INSTALL_COMMAND} again`,
          ),
        );
        continue;
      }
      const linked = await attempt(link(capabilities, at, path.join(folder, SKILLS, skill)));
      if (linked._tag === "Right") done.push(`linked ${name} to ${SKILLS}/${skill}`);
      else
        failed.push(
          failure(
            `cannot link ${name} to ${SKILLS}/${skill}: ${linked.left.message}`,
            `read the skill at ${SKILLS}/${skill}/SKILL.md, or ask the person to allow writes to ${skillFolder} and run ${INSTALL_COMMAND} again`,
          ),
        );
    }
  }
  return { done, failed };
}
