// The output of one run of the aula command. The run writes to stdout and stderr only here, and
// the order is fixed:
// - a result goes to stdout at once (`log.out`, `log.write`);
// - progress (`log.progress`) replaces one line of a terminal at once. For a server that builds, each one is a line
//   of stdout, so the server can show it while the command runs. Each other run has no progress;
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
}

/** Who reads the progress of a run: a person at a terminal (stderr is one), a server that builds, or no one. */
export type ProgressReader = "terminal" | "server" | "none";

/** The output of one run, on `stdout` and `stderr` (each writes a text). */
export function runLog(stdout: (text: string) => void, stderr: (text: string) => void, reader: ProgressReader): RunLog {
  const notices: string[] = [];
  let showing = false;
  const clear = (): void => {
    if (!showing) return;
    showing = false;
    stderr("\r\x1b[2K");
  };
  const replace = (line: string | null | undefined): void => {
    if (line == null) {
      clear();
      return;
    }
    showing = true;
    stderr(`\r\x1b[2K${line}`);
  };
  const print = (line: string | null | undefined): void => {
    if (line != null) stdout(`${line}\n`);
  };
  const progress = { terminal: replace, server: print, none: null }[reader];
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
      progress,
    },
    notice: (line) => void notices.push(line),
    [Symbol.dispose]: () => {
      clear();
      for (const line of notices.splice(0)) stderr(`${line}\n`);
    },
  };
}
