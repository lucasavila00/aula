// `aula install`: installs and updates aula in a folder. It adds the three aula packages at the
// version of the running CLI with the package manager of the lockfile, writes a tsconfig.json when
// there is none, and links the skills of `@beff/aula-method` into `.claude/skills/` and
// `.agents/skills/`. npm is the only source of the skills: a link changes with the package.
//
// The engine plans the steps (`install-packages`, then `install-skills` after the packages) as
// effects (effects.ts) and writes nothing. Each step runs, also after a step that failed. The
// result has the steps that were done (or would be done, in a dry run) and an error for each step
// that failed, with what to do next: an agent in a sandbox that cannot write `.claude/` reads it and
// tells the person.

import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type Diagnostic,
  getEngineMemoized,
  type InstallStep,
  type RunStorageCapability,
} from "aula-engine";
import type { FsCapability } from "aula-voice/node";

import { apply, type Outcome, type SpawnCapability } from "./effects.ts";

/** The command that installs and updates aula. */
export const INSTALL_COMMAND = "npx -y @beff/aula-cli@latest install";

/** What `install` uses: the files, the package manager (`spawn`), the engine and the values of the
 * run. */
type InstallCapabilities = Capabilities<AssetsCapability | FsCapability | RunStorageCapability | SpawnCapability>;

/** Installs aula at `version` (the version of the running CLI) in `folder`. With `dryRun`, it
 * changes nothing and gives what it would do. */
export async function install(
  capabilities: InstallCapabilities,
  folder: string,
  version: string,
  dryRun: boolean,
): Promise<Outcome> {
  const engine = await getEngineMemoized(capabilities);
  const runSteps = async (steps: readonly InstallStep[]): Promise<Outcome> => {
    const lines: string[] = [];
    const failed: Diagnostic[] = [];
    for (const step of steps) {
      const outcome = await apply(capabilities, step);
      lines.push(...outcome.lines);
      failed.push(...outcome.failed);
    }
    return { lines, failed };
  };
  const packages = await runSteps(engine.install.installPackages(folder, version, dryRun));
  const skills = await runSteps(engine.install.installSkills(folder, dryRun));
  return { lines: [...packages.lines, ...skills.lines], failed: [...packages.failed, ...skills.failed] };
}
