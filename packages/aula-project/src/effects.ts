// Effects: the changes of a command to the files and the processes, as plain data. The engine
// plans the steps of `aula install` (`install-packages` and `install-skills`), and gives the
// lines of a dry run as steps too; `apply` (the executor) is the only code that writes or runs a
// process. A dry run has the same diagnostics and lines as the real run.

import type { spawn } from "node:child_process";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import {
  type ApplyFailure,
  type Effect,
  type Either,
  getEngine,
  type InstallStep,
  type RunStorageCapability,
  type StepResult,
} from "aula-engine";
import type { FsCapability } from "aula-voice/node";

/** Child processes: `node:child_process` `spawn`. */
export type SpawnCapability = Capability<"spawn", typeof spawn>;

/** Runs `command` with `args` in the folder `cwd`, with its output on the output of this process:
 * its exit code (1 after a signal). It rejects when the command cannot start. */
export function runShown(
  capabilities: Capabilities<SpawnCapability | RunStorageCapability>,
  command: string,
  args: readonly string[],
  cwd: string,
): Promise<number> {
  const child = capabilities.spawn(command, args, { cwd, stdio: ["ignore", "inherit", "inherit"] });
  const { install } = getEngine(capabilities);
  return new Promise((resolve, reject) => {
    child.on("error", (e) => {
      if ("code" in e && e.code === "ENOENT") reject(new Error(install.runMissing(command)));
      else reject(new Error(install.runError(command, e.message)));
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

/** The lines to print, and an error for each step that failed. */
export type Outcome = StepResult;

/** `cause` as an Error. */
const asError = (cause: unknown): Error => (cause instanceof Error ? cause : new Error(String(cause)));

/** Does `effect`: the reason when it fails, or null when it succeeds. */
async function perform(
  capabilities: Capabilities<FsCapability | SpawnCapability | RunStorageCapability>,
  effect: Effect,
): Promise<string | null | undefined> {
  const { install } = getEngine(capabilities);
  try {
    switch (effect.tag) {
      case "run": {
        const { command, args, cwd } = effect.val;
        const code = await runShown(capabilities, command, args, cwd);
        if (code !== 0) return install.runExit(code);
        break;
      }
      case "write": {
        const [file, text] = effect.val;
        await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
        await capabilities.fs.writeFile(file, text);
        break;
      }
      case "remove":
        await capabilities.fs.rm(effect.val, { recursive: true });
        break;
      case "link": {
        const [at, target] = effect.val;
        await capabilities.fs.mkdir(path.dirname(at), { recursive: true });
        await capabilities.fs.symlink(path.relative(path.dirname(at), target), at);
        break;
      }
    }
    return null;
  } catch (cause: unknown) {
    return asError(cause).message;
  }
}

/** Reads `file` as UTF-8 text: a Left when it cannot be read. */
export async function read(
  capabilities: Capabilities<FsCapability>,
  file: string,
  _encoding: "utf8",
): Promise<Either<Error, string>> {
  try {
    return { _tag: "Right", right: capabilities.fs.readFileSync(file, "utf8") };
  } catch (cause: unknown) {
    return { _tag: "Left", left: asError(cause) };
  }
}

/** The executor: applies the effects of `step` in order. After an effect fails, the other effects
 * of the step do not run. A step that was refused or waits is its error: in a real run the steps
 * above were applied. */
export async function apply(
  capabilities: Capabilities<FsCapability | SpawnCapability | RunStorageCapability>,
  step: InstallStep,
): Promise<Outcome> {
  const { install } = getEngine(capabilities);
  if (step.tag !== "apply") return install.stepOutcome(step, undefined);
  let failure: ApplyFailure | null | undefined;
  for (const [effect, shown] of step.val.effects.entries()) {
    const reason = await perform(capabilities, shown.effect);
    if (reason != null) {
      failure = { effect, reason };
      break;
    }
  }
  return install.stepOutcome(step, failure);
}
