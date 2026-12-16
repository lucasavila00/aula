// The error screen, and the stale-bundle screen beside it. An error that no code handles goes up
// to the one handler of the page (the
// `error` and `unhandledrejection` events of the window, and the errors of the narrator workers).
// The handler stops the app and puts this screen in place of the page: the message with its
// `cause` chain (one `caused by:` line for each cause) and the stack of the deepest cause, as
// the browser wrote it (a frame in a bundle names the bundle's URL, not the user's file: the page
// has no engine to read it), a "Reload" button, and a "Copy a bug report" button with the same report in a
// closed block, for a browser that refuses the clipboard (report.ts). The app does not go on in a
// broken state.

import type { UiStrings } from "aula-site";

/** An error that comes from outside the page's own code (a worker, a script that did not load):
 * its message, and its stack as the browser gave it. */
export class ForeignError extends Error {
  constructor(message: string, stack: string) {
    super(message);
    this.stack = stack;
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
  /** Each line of the stack of the deepest cause after its message, as the browser wrote it. */
  stack: string[];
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

/** The screen's text of `error` (any thrown value). */
export function crashOf(error: unknown): Crash {
  // The error and its causes, in order: a cause that is in the chain already ends it.
  const chain: unknown[] = [error];
  let last: unknown = error;
  while (last instanceof Error && last.cause != null && !chain.includes(last.cause)) {
    last = last.cause;
    chain.push(last);
  }
  const message = chain.map((link, i) => (i === 0 ? messageOf(link) : `caused by: ${messageOf(link)}`)).join("\n");
  const deepest = chain.findLast((link) => link instanceof Error);
  return { message, stack: deepest instanceof Error ? stackLines(deepest) : [] };
}

/** The crash of a worker, for the page (`describe` of the pool's worker side): the message with
 * its cause chain, and the stack text of the deepest cause. The page shows it as a `ForeignError`. */
export function workerCrash(error: unknown): { message: string; stack: string } {
  const crash = crashOf(error);
  return { message: crash.message, stack: crash.stack.map((line) => `    ${line}`).join("\n") };
}

/** Puts the stale-bundle screen in place of the whole page (#1314): the site bundle did not
 * decode as the shape this build reads (a copy of another build, from the browser's cache), so
 * the page's files do not match. Reloading fetches a fresh `index.html`, which names this build's
 * files. It is not the error screen: there is no error to report. */
export function showStale(document: Document, actions: { reload(): void }, strings: UiStrings): void {
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string) => {
    const made = document.createElement(tag);
    made.className = className;
    made.textContent = text;
    return made;
  };
  const screen = element("div", "crash stale", "");
  screen.setAttribute("role", "alert");
  screen.append(element("h1", "", strings.crash.staleTitle), element("p", "message", strings.crash.staleMessage));
  const reload = element("button", "reload", strings.crash.reload);
  reload.addEventListener("click", () => {
    actions.reload();
  });
  const buttons = element("div", "buttons", "");
  buttons.append(reload);
  screen.append(buttons);
  document.body.replaceChildren(screen);
}

/** What the buttons of the error screen do. */
export interface CrashActions {
  reload(): void;
  /** The bug report, with the errors so far. */
  report(): string;
  /** Puts `text` on the clipboard. */
  copy(text: string): Promise<void>;
}

/** Puts the error screen of `crash` in place of the whole page. Gives the function that writes
 * the report of the block again (after an error that came later). */
export function showCrash(document: Document, crash: Crash, actions: CrashActions, strings: UiStrings): () => void {
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string) => {
    const made = document.createElement(tag);
    made.className = className;
    made.textContent = text;
    return made;
  };
  const screen = element("div", "crash", "");
  screen.setAttribute("role", "alert");
  screen.append(element("h1", "", strings.crash.stopped), element("p", "message", crash.message));
  if (crash.stack.length > 0) screen.append(element("pre", "stack", crash.stack.join("\n")));
  const report = element("details", "report", "");
  const reportText = element("pre", "", actions.report());
  report.append(element("summary", "", strings.crash.bugReport), reportText);
  const reload = element("button", "reload", strings.crash.reload);
  reload.addEventListener("click", () => {
    actions.reload();
  });
  const copy = element("button", "copy", strings.crash.copyBugReport);
  copy.addEventListener("click", () => {
    // A refused clipboard goes up as an error: it is in the report of the block.
    void actions.copy(actions.report()).then(() => {
      copy.textContent = strings.crash.copied;
    });
  });
  const buttons = element("div", "buttons", "");
  buttons.append(reload, copy);
  screen.append(report, buttons);
  document.body.replaceChildren(screen);
  return () => {
    reportText.textContent = actions.report();
  };
}
