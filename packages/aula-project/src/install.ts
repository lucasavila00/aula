// `aula install`: installs and updates aula in a folder. It adds the three aula packages at the
// version of the running CLI with the package manager of the lockfile, writes a tsconfig.json when
// there is none, and links the skills of `@beff/aula-method` into `.claude/skills/` and
// `.agents/skills/`. npm is the only source of the skills: a link changes with the package.
//
// `plan` gives the steps as effects (effects.ts) and writes nothing. Each step runs, also after a
// step that failed. The result has the steps that were done (or would be done, in a dry run) and
// an error for each step that failed, with what to do next: an agent in a sandbox that cannot
// write `.claude/` reads it and tells the person.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { type Diagnostic, error } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { apply, describe, type Effect, type Outcome, type RunCommandCapability, shown, type Step } from "./effects.ts";
import { attempt } from "./pool.ts";

/** The command that installs and updates aula. */
export const INSTALL_COMMAND = "npx -y @beff/aula-cli@latest install";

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

/** The flag that saves the exact version, for each package manager. */
const EXACT: Readonly<Record<PackageManager, string>> = {
  npm: "--save-exact",
  pnpm: "--save-exact",
  yarn: "--exact",
  bun: "--exact",
};

const CODE = "install-failed";

const failure = (message: string, hint: string): Diagnostic => error(message, { code: CODE, hint });

const applied = (effects: readonly Effect[], hint: string): Step => ({ kind: "apply", effects, code: CODE, hint });

/** The steps that install aula at `version` in `folder`. It writes nothing. It reads just before
 * each step, so in a real run it reads the skills after the packages are there. */
export async function* plan(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  version: string,
): AsyncGenerator<Step> {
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
  ])
    yield applied([{ kind: "run", command: manager, args, cwd: folder }], again);
  const tsconfig = path.join(folder, "tsconfig.json");
  if (!capabilities.fs.existsSync(tsconfig))
    yield applied(
      [{ kind: "write", file: tsconfig, text: `${JSON.stringify(TSCONFIG, null, 2)}\n` }],
      `ask the person to allow writes to ${folder}`,
    );
  const read = await attempt(capabilities.fs.readdir(path.join(folder, SKILLS), { withFileTypes: true }));
  if (read._tag === "Left") {
    yield {
      kind: "wait",
      does: `link each skill of ${SKILLS} into ${SKILL_FOLDERS.join(" and ")}`,
      failed: failure(
        `cannot read the skills in ${SKILLS}: ${read.left.message}`,
        `@beff/aula-method is not installed: fix the errors above and run ${INSTALL_COMMAND} again`,
      ),
    };
    return;
  }
  for (const skill of read.right.filter((entry) => entry.isDirectory()).map((entry) => entry.name)) {
    for (const skillFolder of SKILL_FOLDERS) {
      const name = `${skillFolder}/${skill}`;
      const at = path.join(folder, skillFolder, skill);
      const link: Effect = { kind: "link", at, target: path.join(folder, SKILLS, skill) };
      // A file or a folder of the person is never removed: only a link is replaced.
      const there = await attempt(capabilities.fs.lstat(at));
      if (there._tag === "Right" && !there.right.isSymbolicLink()) {
        const kind = there.right.isDirectory() ? "a folder" : "a file";
        yield {
          kind: "refuse",
          failed: failure(
            `cannot ${describe(link, folder)}: ${name} is ${kind}, not a link`,
            `remove or rename ${name}, then run ${INSTALL_COMMAND} again`,
          ),
        };
        continue;
      }
      yield applied(
        there._tag === "Right" ? [{ kind: "remove", path: at }, link] : [link],
        `read the skill at ${SKILLS}/${skill}/SKILL.md, or ask the person to allow writes to ${skillFolder} and run ${INSTALL_COMMAND} again`,
      );
    }
  }
}

/** Installs aula at `version` (the version of the running CLI) in `folder`. With `dryRun`, it
 * changes nothing and gives what it would do. */
export async function install(
  capabilities: Capabilities<FsCapability | RunCommandCapability>,
  folder: string,
  version: string,
  dryRun: boolean,
): Promise<Outcome> {
  const lines: string[] = [];
  const failed: Diagnostic[] = [];
  for await (const step of plan(capabilities, folder, version)) {
    const outcome = dryRun ? shown(step, folder) : await apply(capabilities, step, folder);
    lines.push(...outcome.lines);
    failed.push(...outcome.failed);
  }
  return { lines, failed };
}
