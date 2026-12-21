// Child processes run to completion, with their output captured. With a `feed`, the child's
// stdin is a pipe that the feed writes (ffmpeg's frames); when the feed throws, the child stops.

import type { Writable } from "node:stream";

import type { Capabilities } from "@beff/diy";
import { aulaError } from "aula-engine";

import type { SpawnCapability } from "aula-project/node";

/** How a command ended: its exit code (null after a signal) and its output. */
export interface Ran {
  code: number | null | undefined;
  signal: NodeJS.Signals | null | undefined;
  stdout: string;
  stderr: string;
}

/** Runs `command` with `args`; rejects only when it cannot start (`<command> is not on the PATH:
 * install <command>`, or `cannot run <command>`), or when `feed` throws. With `feed`, the
 * child's stdin is a pipe: the feed stops the child when it throws (a SIGTERM alone does not
 * stop a child that waits on a read of its stdin: the end of its stdin wakes the read, so the
 * SIGTERM comes first and the end of the stdin follows). */
export async function run(
  capabilities: Capabilities<SpawnCapability>,
  command: string,
  args: readonly string[],
  options: { cwd?: string | null | undefined; feed?: ((stdin: Writable) => Promise<void>) | null | undefined },
): Promise<Ran> {
  const { feed } = options;
  const child =
    feed == null
      ? capabilities.spawn(command, args, {
          cwd: options.cwd == null ? undefined : options.cwd,
          stdio: ["ignore", "pipe", "pipe"],
        })
      : capabilities.spawn(command, args, {
          cwd: options.cwd == null ? undefined : options.cwd,
          stdio: ["pipe", "pipe", "pipe"],
        });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (d: string) => (stdout += d));
  child.stderr.on("data", (d: string) => (stderr += d));
  // The exit gives its error as a value, not a rejection: when `feed` throws, nothing awaits
  // the exit after the child stops.
  const exited = new Promise<{ ran: Ran } | { error: Error }>((resolve) => {
    child.on("error", (e) => {
      if ("code" in e && e.code === "ENOENT")
        resolve({ error: aulaError(`${command} is not on the PATH`, `install ${command}`, e) });
      else resolve({ error: new Error(`cannot run ${command}: ${e.message}`, { cause: e }) });
    });
    child.on("close", (code, signal) => resolve({ ran: { code, signal, stdout, stderr } }));
  });
  // A write after the child stopped fails quietly; the exit then has the reason.
  child.stdin?.on("error", () => undefined);
  using _stop = {
    [Symbol.dispose]: () => {
      child.kill();
      child.stdin?.destroy();
    },
  };
  if (feed != null && child.stdin != null) {
    await feed(child.stdin);
    child.stdin.end();
  }
  const ended = await exited;
  if ("error" in ended) throw ended.error;
  return ended.ran;
}
