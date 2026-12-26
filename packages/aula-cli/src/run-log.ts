// The output of one run of the aula command. The run writes to stdout and stderr only here, and
// the order is fixed:
// - a result goes to stdout at once (`log.out`, `log.write`);
// - progress (`log.progress`) replaces one line of a terminal at once. For a server that builds, each one is a line
//   of stdout, so the server can show it while the command runs. Each other run has no progress;
// - for that server only, `log.working` prints a line when the run printed none for 5 seconds;
// - the error of the run goes to stderr at once (`log.err`).

import type { Log } from "aula-engine/capability";

/** The output of one run. The commands get `log`. The dispose clears the progress line. */
export interface RunLog extends Disposable {
  readonly log: Log;
}

/** Who reads the progress of a run: a person at a terminal (stderr is one), a server that builds, or no one. */
export type ProgressReader = "terminal" | "server" | "none";

/** Empties the line of a terminal that has the progress. */
const CLEAR_LINE = "\r\x1b[2K";

/** The time with no line before `log.working` prints one, in milliseconds. */
const QUIET_MS = 5000;

/** What writes a text of a run. `progress` writes to the terminal, and does not wait for the types of the videos. */
interface Writers {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly progress: (text: string) => void;
}

/** The output of one run, on `writers`. `now` is the time in milliseconds. */
export function runLog(writers: Writers, reader: ProgressReader, now: () => number): RunLog {
  const { stdout, stderr } = writers;
  let printed = now();
  let showing = false;
  const clear = (): void => {
    if (!showing) return;
    showing = false;
    writers.progress(CLEAR_LINE);
  };
  const replace = (line: string | null | undefined): void => {
    if (line == null) {
      clear();
      return;
    }
    showing = true;
    writers.progress(`${CLEAR_LINE}${line}`);
  };
  const print = (line: string | null | undefined): void => {
    if (line == null) return;
    printed = now();
    stdout(`${line}\n`);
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
      working:
        reader === "server"
          ? (line) => {
              if (now() - printed >= QUIET_MS) print(line);
            }
          : null,
    },
    [Symbol.dispose]: clear,
  };
}
