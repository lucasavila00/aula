// The output of one run of the aula command. The run writes to stdout and stderr only here, and
// the order is fixed:
// - a result goes to stdout at once (`log.out`, `log.write`);
// - progress replaces one line on stderr at once (`log.progress`), only when `terminal`;
// - the error of the run goes to stderr at once (`log.err`);
// - a notice is a line about aula itself, not about the work (aula is out of date, #1651). It is
//   held, and goes to stderr after each other line of the run.

import type { Log } from "aula-engine/capability";

/** The output of one run. The commands get `log`. The dispose prints the held notices: the entry
 * point holds the value with `using`, so they are the last lines of the run, also after an error. */
export interface RunLog extends Disposable {
  readonly log: Log;
  /** Holds the line `line` for the end of the run. */
  notice(line: string): void;
  /** Prints the held notices now: for a command that does not end (`aula dev`). */
  flush(): void;
}

/** The output of one run, on `stdout` and `stderr` (each writes a text). `terminal` is true when
 * stderr is a terminal: only then does `progress` replace a line on stderr. */
export function runLog(stdout: (text: string) => void, stderr: (text: string) => void, terminal: boolean): RunLog {
  const notices: string[] = [];
  let showing = false;
  const clear = (): void => {
    if (!showing) return;
    showing = false;
    stderr("\r\x1b[2K");
  };
  const flush = (): void => {
    clear();
    for (const line of notices.splice(0)) stderr(`${line}\n`);
  };
  const progress = terminal
    ? (line: string | null | undefined): void => {
        if (line == null) {
          clear();
          return;
        }
        showing = true;
        stderr(`\r\x1b[2K${line}`);
      }
    : undefined;
  return {
    log: {
      out: (line) => {
        clear();
        stdout(`${line}\n`);
      },
      write: (text) => {
        clear();
        stdout(text);
      },
      err: (line) => {
        clear();
        stderr(`${line}\n`);
      },
      ...(progress == null ? {} : { progress }),
    },
    notice: (line) => void notices.push(line),
    flush,
    [Symbol.dispose]: flush,
  };
}
