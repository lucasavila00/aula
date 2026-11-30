// Child processes run to completion, with their output captured.

import type { Capabilities } from "@beff/diy";

import type { SpawnCapability } from "./capabilities.ts";
import { LonimError } from "./lonim-error.ts";

/** How a command ended: its exit code (null after a signal) and its output. */
export interface Ran {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/** Runs `command` with `args`; rejects only when it cannot start (`<command> is not on the PATH:
 * install <command>`, or `cannot run <command>`). */
export function run(
  capabilities: Capabilities<SpawnCapability>,
  command: string,
  args: readonly string[],
  options: { cwd?: string } = {},
): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = capabilities.spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => (stdout += d));
    child.stderr.on("data", (d: string) => (stderr += d));
    child.on("error", (e) => {
      if ("code" in e && e.code === "ENOENT")
        reject(new LonimError(`${command} is not on the PATH`, `install ${command}`));
      else reject(new Error(`cannot run ${command}: ${e.message}`));
    });
    child.on("close", (code, signal) => {
      resolve({ code, signal, stdout, stderr });
    });
  });
}

/** `exit status: N` or `signal: S`, as Rust prints an exit status. */
export function status(ran: { code: number | null; signal: NodeJS.Signals | null }): string {
  return ran.signal ? `signal: ${ran.signal}` : `exit status: ${String(ran.code)}`;
}
