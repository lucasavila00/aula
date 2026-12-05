// The error screen. An error that no code handles goes up to the one handler of the page (the
// `error` and `unhandledrejection` events of the window, and the errors of the narrator workers).
// The handler stops the app and puts this screen in place of the page: the message, the place
// (`file:line:col`, the original place in the user's files when the error comes from a bundle),
// the stack and a "Reload" button. The app does not go on in a broken state.

import type { StackFrame } from "@beff/aula-core/run";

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
  message: string;
  /** `file:line:col` of the error's top frame, or null when the error has no stack. */
  place: string | null;
  /** Each frame, `at function (file:line:col)`. */
  stack: string[];
}

/** `file:line:col` of `frame`. */
const at = (frame: StackFrame): string => `${frame.file}:${String(frame.line)}:${String(frame.col)}`;

/** The screen's text of `error` (any thrown value), with `frames` (the frames of an error at
 * their original places). */
export function crashOf(error: unknown, frames: (error: Error) => StackFrame[]): Crash {
  if (!(error instanceof Error)) return { message: String(error), place: null, stack: [] };
  const all = frames(error);
  const [top] = all;
  return {
    message: error.name === "Error" || error.name === "" ? error.message : `${error.name}: ${error.message}`,
    place: top ? at(top) : null,
    stack: all.map((frame) => (frame.function === "" ? `at ${at(frame)}` : `at ${frame.function} (${at(frame)})`)),
  };
}

/** Puts the error screen of `crash` in place of the whole page; its button calls `reload`. */
export function showCrash(document: Document, crash: Crash, reload: () => void): void {
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string) => {
    const made = document.createElement(tag);
    made.className = className;
    made.textContent = text;
    return made;
  };
  const screen = element("div", "crash", "");
  screen.setAttribute("role", "alert");
  screen.append(element("h1", "", "The app stopped because of an error."), element("p", "message", crash.message));
  if (crash.place !== null) screen.append(element("p", "place", `at ${crash.place}`));
  if (crash.stack.length > 0) screen.append(element("pre", "stack", crash.stack.join("\n")));
  const button = element("button", "reload", "Reload");
  button.addEventListener("click", reload);
  screen.append(button);
  document.body.replaceChildren(screen);
}
