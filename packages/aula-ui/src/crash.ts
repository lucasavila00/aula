// The text of an error that no code handled (#2266): what the error screen (crash-screen.tsx) and
// the bug report (report.ts) show. The player and the aula-cloud web app each have one handler of
// the page (the `error` and `unhandledrejection` events of the window); it makes the `Crash` of
// the error with `crashOf`: the message with its `cause` chain (one `caused by:` line for each
// cause), the place (`file:line:col`; a frame in a bundle names the bundle's URL, not the user's
// file) and the stack as the browser wrote it. A worker of the player with the engine describes
// its own error and posts the `Crash` (`CrashError`).

/** An error that comes from outside the page's own code (a worker, a script that did not load):
 * its message, and its stack as the browser gave it. */
export class ForeignError extends Error {
  constructor(message: string, stack: string) {
    super(message);
    this.stack = stack;
  }
}

/** The file of the app at `url` that did not load: `cause` is the browser's error. */
export class FileError extends Error {
  readonly url: string;
  constructor(url: string, cause: unknown) {
    super(`${url} did not load`, { cause });
    this.url = url;
  }
}

/** The stack text of one place, `    at url:line:col`, or "" when there is no place. */
export function placeStack(url: string, line: number, column: number): string {
  return url === "" ? "" : `    at ${url}:${String(line)}:${String(column)}`;
}

/** What the error screen shows. */
export interface Crash {
  /** The message, then one `caused by: <message>` line for each cause. */
  message: string;
  /** `file:line:col` of the error, or null when it has none. */
  place: string | null | undefined;
  /** Each frame of the stack, `at function (file:line:col)`, or each line of the stack as the
   * browser wrote it. */
  stack: string[];
  /** The URL of the file of the app that did not load (`FileError`). */
  missingFile?: string | null | undefined;
}

/** A crash that a worker described: the page's handler shows it as it is. */
export class CrashError extends Error {
  readonly crash: Crash;
  constructor(crash: Crash) {
    super(crash.message);
    this.crash = crash;
  }
}

/** `file:line:col` of a place, or null when there is no file. */
export function placeText(file: string, line: number, column: number): string | null | undefined {
  return file === "" ? null : `${file}:${String(line)}:${String(column)}`;
}

/** The message of one error of the chain. */
const messageOf = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);
  return error.name === "Error" || error.name === "" ? error.message : `${error.name}: ${error.message}`;
};

/** The lines of the stack of `error` after its message (V8 starts the stack with
 * `<name>: <message>`; the other browsers give only the frames). */
const stackLines = (error: Error): string[] => {
  const stack = error.stack ?? "";
  const head = String(error);
  const frames = stack.startsWith(head) ? stack.slice(head.length) : stack;
  return frames
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
};

/** The screen's text of `error` (any thrown value) on the page, where `place` is the place that
 * the browser gave (the `error` event), or null. A `CrashError` is the crash of a worker. */
export function crashOf(error: unknown, place: string | null | undefined): Crash {
  if (error instanceof CrashError) return error.crash;
  // The error and its causes, in order: a cause that is in the chain already ends it.
  const chain: unknown[] = [error];
  let last: unknown = error;
  while (last instanceof Error && last.cause != null && !chain.includes(last.cause)) {
    last = last.cause;
    chain.push(last);
  }
  const message = chain.map((link, i) => (i === 0 ? messageOf(link) : `caused by: ${messageOf(link)}`)).join("\n");
  const missing = chain.find((link) => link instanceof FileError);
  const deepest = chain.findLast((link) => link instanceof Error);
  return {
    message,
    place,
    stack: deepest instanceof Error ? stackLines(deepest) : [],
    ...(missing == null ? {} : { missingFile: missing.url }),
  };
}

/** The part of a worker's global scope (`self`) that tells its errors. */
export interface ErrorScope {
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  addEventListener(type: "unhandledrejection", listener: (event: PromiseRejectionEvent) => void): void;
}

/** Calls `tell` with the crash of each error that no code of the worker of `scope` handled. The worker posts it to its
 * page. */
export function onWorkerError(scope: ErrorScope, tell: (crash: Crash) => void): void {
  scope.addEventListener("error", (event) => {
    event.preventDefault();
    const place = placeText(event.filename, event.lineno, event.colno);
    tell(crashOf(event.error ?? new Error(event.message), place));
  });
  scope.addEventListener("unhandledrejection", (event) => {
    event.preventDefault();
    tell(crashOf(event.reason, null));
  });
}

/** The crash of the `error` event of a worker, as its page gets it: a worker that did not load, or an error that the worker
 * did not tell. `script` is the URL of the worker, and `loaded` is true when its code ran. */
export function workerCrash(event: ErrorEvent, script: string, loaded: boolean): Crash {
  event.preventDefault();
  const message = event.message || "the worker did not load";
  // The event of a script that is not there has no message and no place.
  const error =
    event.message === "" || event.message == null
      ? null
      : new ForeignError(message, placeStack(event.filename, event.lineno, event.colno));
  return crashOf(loaded ? (error ?? message) : new FileError(script, error), null);
}

/** Calls `then` after `seconds`, unless it is disposed first: `after` of the clock of a page. */
export type After = (seconds: number, then: () => void) => Disposable;

/** The time that a worker has to start: a request for its code that gets no answer gives no event. */
const START_SECONDS = 30;

/** Calls `late` with the crash of a worker that did not start in time. `script` is the URL of the worker. Dispose it when
 * the code of the worker runs, and when the worker stops. */
export function startLimit(after: After, script: string, late: (crash: Crash) => void): Disposable {
  return after(START_SECONDS, () => {
    const message = `${script} did not start in ${String(START_SECONDS)} seconds. Reload the page.`;
    late({ message, place: null, stack: [] });
  });
}
