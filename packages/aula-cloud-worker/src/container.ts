// The Container of a build: commands with a deadline, and a graceful stop. destroy() stops a
// Container with SIGKILL, which looks like an out-of-memory kill (exit code 137). A build ends
// with SIGTERM, waits for the main process to exit, and destroys the Container only if it still
// runs after 5 s.

const SIGTERM = 15;
const STOP_MS = 5_000;
/** The exit code that runCommand gives a command that ran past its deadline: as GNU timeout. */
export const TIMED_OUT = 124;

/** A command's exit code and its output (stdout and stderr). */
export interface CommandResult {
  readonly code: number;
  readonly output: string;
}

/** The part of a Container that runs commands: a real Container, or a fake one in a test. */
export type CommandContainer = Pick<Container, "exec">;

/** The options of runCommand; every field may be absent. */
export interface RunOptions {
  readonly cwd?: string | null | undefined;
  readonly env?: Record<string, string> | null | undefined;
  readonly stderr?: "combined" | "ignore" | null | undefined;
  readonly stdin?: ReadableStream<Uint8Array> | null | undefined;
  readonly timeoutMs: number;
}

/** Stops a build Container: sends SIGTERM, waits up to 5 s for it to exit, then destroys it if it
 * still runs. A container that SIGTERM stopped gives a monitor error for its non-zero exit code:
 * that is still a clean stop. */
export async function stopContainer(
  container: Pick<Container, "running" | "signal" | "monitor" | "destroy">,
  waitMs?: number | null | undefined,
): Promise<void> {
  if (!container.running) return;
  container.signal(SIGTERM);
  const timeout = Promise.withResolvers<void>();
  const timer = setTimeout(() => {
    timeout.resolve();
  }, waitMs ?? STOP_MS);
  using _clear = {
    [Symbol.dispose]: () => {
      clearTimeout(timer);
    },
  };
  try {
    await Promise.race([container.monitor(), timeout.promise]);
  } catch {
    // The monitor rejects when the container exits with a non-zero code (143 after SIGTERM).
  }
  if (container.running) await container.destroy();
}

/** Runs one command in a Container with a deadline, without a shell: the command is the process,
 * so an abort signal kills it (not a shell that leaves it running with the output pipes open). A
 * command that runs past timeoutMs is killed and gives TIMED_OUT. */
export async function runCommand(
  container: CommandContainer,
  cmd: readonly string[],
  options: RunOptions,
): Promise<CommandResult> {
  const controller = new AbortController();
  const expired = Promise.withResolvers<null>();
  const timer = setTimeout(() => {
    controller.abort();
    expired.resolve(null);
  }, options.timeoutMs);
  using _clear = {
    [Symbol.dispose]: () => {
      clearTimeout(timer);
    },
  };
  const timedOut = (): CommandResult => ({
    code: TIMED_OUT,
    output: `timed out after ${String(Math.round(options.timeoutMs / 1000))} s`,
  });
  try {
    const work = container
      .exec([...cmd], {
        ...(options.cwd == null ? {} : { cwd: options.cwd }),
        ...(options.env == null ? {} : { env: options.env }),
        ...(options.stderr == null ? {} : { stderr: options.stderr }),
        ...(options.stdin == null ? {} : { stdin: options.stdin }),
        signal: controller.signal,
      })
      .then(async (process) => {
        const { stdout, exitCode } = await process.output();
        return { code: exitCode, output: new TextDecoder().decode(stdout) };
      });
    const result = await Promise.race([work, expired.promise]);
    return result ?? timedOut();
  } catch (error) {
    if (controller.signal.aborted) return timedOut();
    throw error;
  }
}

/** Runs a command again while `retry` says that its result can be transient. `onRetry` sees each
 * retry, with the failed result and the number of the next attempt (1 for the second). */
export async function retryCommand(
  run: () => Promise<CommandResult>,
  options: {
    readonly attempts: number;
    readonly retry: (result: CommandResult) => boolean;
    readonly onRetry?: ((result: CommandResult, next: number) => void) | null | undefined;
  },
): Promise<CommandResult> {
  let result = await run();
  for (let next = 1; next < options.attempts && options.retry(result); next++) {
    options.onRetry?.(result, next);
    result = await run();
  }
  return result;
}
