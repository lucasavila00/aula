// Effects: the changes of a command to the files and the processes, as plain data. The engine
// plans the steps of `aula install` (`install-packages` and `install-skills`); `apply` (the
// executor) is the only code that writes or runs a process, and `shown` (the printer) gives the
// same steps as text: a dry run uses `shown` in place of `apply`. The two give the same
// diagnostics, so a dry run has the same message and exit code.

import type { spawn } from "node:child_process";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { aulaError, type Diagnostic, type Effect, type Either, error, type InstallStep } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

/** Child processes: `node:child_process` `spawn`. */
export type SpawnCapability = Capability<"spawn", typeof spawn>;

/** The code of an error of an effect of `aula install`. */
const CODE = "install-failed";

/** Runs `command` with `args` in the folder `cwd`, with its output on the output of this process:
 * its exit code (1 after a signal). It rejects when the command cannot start. */
export function runShown(
  capabilities: Capabilities<SpawnCapability>,
  command: string,
  args: readonly string[],
  cwd: string,
): Promise<number> {
  const child = capabilities.spawn(command, args, { cwd, stdio: ["ignore", "inherit", "inherit"] });
  return new Promise((resolve, reject) => {
    child.on("error", (e) => {
      if ("code" in e && e.code === "ENOENT") reject(aulaError(`${command} is not on the PATH`, `install ${command}`));
      else reject(new Error(`cannot run ${command}: ${e.message}`));
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

/** The lines to print, and an error for each step that failed. */
export interface Outcome {
  readonly lines: readonly string[];
  readonly failed: readonly Diagnostic[];
}

/** The printer: what `apply` would do with `step`, and the error of a step that cannot be done. */
export function shown(step: InstallStep): Outcome {
  if (step.tag === "apply")
    return { lines: step.val.effects.map((effect) => `would ${effect.text}`), failed: [] };
  if (step.tag === "refuse") return { lines: [], failed: [step.val] };
  return { lines: [`would ${step.val.does}, after the steps above`], failed: [] };
}

/** `cause` as an Error. */
const asError = (cause: unknown): Error => (cause instanceof Error ? cause : new Error(String(cause)));

/** Does `effect`: a Left with the reason when it fails. */
async function perform(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  effect: Effect,
): Promise<Either<Error, void>> {
  try {
    switch (effect.tag) {
      case "run": {
        const { command, args, cwd } = effect.val;
        const code = await runShown(capabilities, command, args, cwd);
        if (code !== 0) throw new Error(`it stopped with exit code ${code}`);
        return { _tag: "Right", right: undefined };
      }
      case "write": {
        const [file, text] = effect.val;
        await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
        await capabilities.fs.writeFile(file, text);
        return { _tag: "Right", right: undefined };
      }
      case "remove":
        await capabilities.fs.rm(effect.val, { recursive: true });
        return { _tag: "Right", right: undefined };
      case "link": {
        const [at, target] = effect.val;
        await capabilities.fs.mkdir(path.dirname(at), { recursive: true });
        await capabilities.fs.symlink(path.relative(path.dirname(at), target), at);
        return { _tag: "Right", right: undefined };
      }
    }
  } catch (cause: unknown) {
    return { _tag: "Left", left: asError(cause) };
  }
}

/** Reads `file` as UTF-8 text: a Left when it cannot be read. */
export async function read(
  capabilities: Capabilities<FsCapability>,
  file: string,
  encoding: "utf8",
): Promise<Either<Error, string>> {
  try {
    return { _tag: "Right", right: capabilities.fs.readFileSync(file, encoding) };
  } catch (cause: unknown) {
    return { _tag: "Left", left: asError(cause) };
  }
}

/** The executor: applies the effects of `step` in order. After an effect fails, the other effects
 * of the step do not run. A step that was refused or waits is its error: in a real run the steps
 * above were applied. */
export async function apply(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  step: InstallStep,
): Promise<Outcome> {
  if (step.tag === "refuse") return { lines: [], failed: [step.val] };
  if (step.tag === "wait") return { lines: [], failed: [step.val.failed] };
  const lines: string[] = [];
  for (const effect of step.val.effects) {
    const done = await perform(capabilities, effect.effect);
    if (done._tag === "Left") {
      const message = `cannot ${effect.text}: ${done.left.message}`;
      return { lines, failed: [error(message, { code: CODE, hint: step.val.hint })] };
    }
    lines.push(`done: ${effect.text}`);
  }
  return { lines, failed: [] };
}
