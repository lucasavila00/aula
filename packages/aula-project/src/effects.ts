// Effects: the changes of a command to the files and the processes, as plain data. A planner gives
// a series of steps. `apply` (the executor) is the only code that writes or runs a process, and
// `shown` (the printer) gives the same steps as text: a dry run uses `shown` in place of `apply`.
// The two give the same diagnostics, so a dry run has the same message and exit code.

import type { spawn } from "node:child_process";
import type { Dirent, Stats } from "node:fs";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import { aulaError, type Diagnostic, type Either, error } from "aula-engine";
import type { FsCapability } from "aula-voice/node";

/** Child processes: `node:child_process` `spawn`. */
export type SpawnCapability = Capability<"spawn", typeof spawn>;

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

/** One change. The paths are absolute. */
export type Effect =
  | { kind: "run"; command: string; args: readonly string[]; cwd: string }
  /** Makes the parent folder. */
  | { kind: "write"; file: string; text: string }
  | { kind: "remove"; path: string }
  /** Makes the parent folder, and writes a relative link. */
  | { kind: "link"; at: string; target: string };

export type Step =
  /** Effects to apply in order. `code` and `hint` are for the error when one of them fails. */
  | { kind: "apply"; effects: readonly Effect[]; code: string; hint: string }
  /** The planner saw that the step cannot be done (a folder at a link path). */
  | { kind: "refuse"; failed: Diagnostic }
  /** The planner cannot plan the step before the steps above are applied. */
  | { kind: "wait"; does: string; failed: Diagnostic };

/** The lines to print, and an error for each step that failed. */
export interface Outcome {
  readonly lines: readonly string[];
  readonly failed: readonly Diagnostic[];
}

/** `file` from `folder`, with `/`. */
const relative = (folder: string, file: string): string => path.relative(folder, file).split(path.sep).join("/");

/** The text of `effect`, with its paths from `folder`: `link .claude/skills/x to node_modules/…/x`. */
export function describe(effect: Effect, folder: string): string {
  if (effect.kind === "run") {
    const where = path.resolve(effect.cwd) === path.resolve(folder) ? "" : ` in ${relative(folder, effect.cwd)}`;
    return `run ${[effect.command, ...effect.args].join(" ")}${where}`;
  }
  if (effect.kind === "write") return `write ${relative(folder, effect.file)}`;
  if (effect.kind === "remove") return `remove ${relative(folder, effect.path)}`;
  return `link ${relative(folder, effect.at)} to ${relative(folder, effect.target)}`;
}

/** The printer: what `apply` would do with `step`, and the error of a step that cannot be done. */
export function shown(step: Step, folder: string): Outcome {
  if (step.kind === "apply")
    return { lines: step.effects.map((effect) => `would ${describe(effect, folder)}`), failed: [] };
  if (step.kind === "refuse") return { lines: [], failed: [step.failed] };
  return { lines: [`would ${step.does}, after the steps above`], failed: [] };
}

/** `cause` as an Error. */
const asError = (cause: unknown): Error => (cause instanceof Error ? cause : new Error(String(cause)));

/** Does `effect`: a Left with the reason when it fails. */
async function perform(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  effect: Effect,
): Promise<Either<Error, void>> {
  try {
    switch (effect.kind) {
      case "run": {
        const code = await runShown(capabilities, effect.command, effect.args, effect.cwd);
        if (code !== 0) throw new Error(`it stopped with exit code ${code}`);
        return { _tag: "Right", right: undefined };
      }
      case "write":
        await capabilities.fs.mkdir(path.dirname(effect.file), { recursive: true });
        await capabilities.fs.writeFile(effect.file, effect.text);
        return { _tag: "Right", right: undefined };
      case "remove":
        await capabilities.fs.rm(effect.path, { recursive: true });
        return { _tag: "Right", right: undefined };
      case "link":
        await capabilities.fs.mkdir(path.dirname(effect.at), { recursive: true });
        await capabilities.fs.symlink(path.relative(path.dirname(effect.at), effect.target), effect.at);
        return { _tag: "Right", right: undefined };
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
): Promise<Either<Error, string>>;
/** Lists `folder`: a Left when it cannot be read. */
export async function read(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  options: { withFileTypes: true },
): Promise<Either<Error, Dirent[]>>;
export async function read(
  capabilities: Capabilities<FsCapability>,
  at: string,
  mode: "utf8" | { withFileTypes: true },
): Promise<Either<Error, string | Dirent[]>> {
  try {
    if (mode === "utf8") return { _tag: "Right", right: capabilities.fs.readFileSync(at, "utf8") };
    return { _tag: "Right", right: await capabilities.fs.readdir(at, mode) };
  } catch (cause: unknown) {
    return { _tag: "Left", left: asError(cause) };
  }
}

/** The stat of `at`, without following a link (`lstat`): a Left when it cannot be read. */
export async function stat(capabilities: Capabilities<FsCapability>, at: string): Promise<Either<Error, Stats>> {
  try {
    return { _tag: "Right", right: await capabilities.fs.lstat(at) };
  } catch (cause: unknown) {
    return { _tag: "Left", left: asError(cause) };
  }
}

/** The executor: applies the effects of `step` in order. After an effect fails, the other effects
 * of the step do not run. A step that was refused or waits is its error: in a real run the steps
 * above were applied. */
export async function apply(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  step: Step,
  folder: string,
): Promise<Outcome> {
  if (step.kind !== "apply") return { lines: [], failed: [step.failed] };
  const lines: string[] = [];
  for (const effect of step.effects) {
    const done = await perform(capabilities, effect);
    if (done._tag === "Left") {
      const message = `cannot ${describe(effect, folder)}: ${done.left.message}`;
      return { lines, failed: [error(message, { code: step.code, hint: step.hint })] };
    }
    lines.push(`done: ${describe(effect, folder)}`);
  }
  return { lines, failed: [] };
}
