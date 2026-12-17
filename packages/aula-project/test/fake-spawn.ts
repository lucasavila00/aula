// A fake `spawn` for the effects that run a command: it keeps each call and the child closes with
// `exitCode` at once.

import type { spawn } from "node:child_process";
import { EventEmitter } from "node:events";

/** A `spawn` that writes `run <command> <args> in <cwd>` to `calls` and gives a child that closes
 * with `exitCode`. */
export function fakeSpawn(calls: string[], exitCode: number): typeof spawn {
  const fake = (command: string, args: readonly string[], options: { cwd: string }): EventEmitter => {
    calls.push(`run ${command} ${args.join(" ")} in ${options.cwd}`);
    const child = new EventEmitter();
    void Promise.resolve().then(() => child.emit("close", exitCode));
    return child;
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- runShown calls spawn as (command, args, options) and reads only its events
  return fake as unknown as typeof spawn;
}
