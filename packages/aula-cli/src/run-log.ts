// The output of one run of the aula command. The run writes to stdout and stderr only here, and
// the order is fixed:
// - a result goes to stdout at once (`log.out`, `log.write`);
// - progress and the error of the run go to stderr at once (`log.err`);
// - a notice is a line about aula itself, not about the work (aula is out of date, #1651). It is
//   held, and goes to stderr after each other line of the run.

import type { LogLike } from "./capabilities.ts";

/** The output of one run. The commands get `log`. The dispose prints the held notices: the entry
 * point holds the value with `using`, so they are the last lines of the run, also after an error. */
export interface RunLog extends Disposable {
  readonly log: LogLike;
  /** Holds the line `line` for the end of the run. */
  notice(line: string): void;
  /** Prints the held notices now: for a command that does not end (`aula web`). */
  flush(): void;
}

/** The output of one run, on `stdout` and `stderr` (each writes a text). */
export function runLog(stdout: (text: string) => void, stderr: (text: string) => void): RunLog {
  const notices: string[] = [];
  const flush = (): void => {
    for (const line of notices.splice(0)) stderr(`${line}\n`);
  };
  return {
    log: { out: (line) => stdout(`${line}\n`), write: stdout, err: (line) => stderr(`${line}\n`) },
    notice: (line) => void notices.push(line),
    flush,
    [Symbol.dispose]: flush,
  };
}
