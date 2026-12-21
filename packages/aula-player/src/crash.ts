// The player's error screen, and the stale-bundle screen beside it. An error that no code
// handles goes up to the one handler of the page (the `error` and `unhandledrejection` events of
// the window, and the errors of the narrator workers). The handler stops the app and puts the
// error screen of aula-ui (`CrashScreen`, the same screen as the aula-cloud web app) in place of
// the page, in the language of the page. The app does not go on in a broken state.
//
// A worker with the engine (the build, the cues, the frames) makes the diagnostic of its error
// with the engine, as Node does (pool/worker-crash.ts), and posts the crash to the page
// (`CrashError` of aula-ui). The page has no engine: an error of its own has the place that the
// browser's `error` event gives, and the stack as the browser wrote it. This file is of the page
// only: a worker does not import it (it has React).

import type { Crash } from "aula-ui/crash";
import { CrashScreen } from "aula-ui/crash-screen";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { fill, type UiStrings } from "./ui-catalog/index.ts";

/** Puts the stale-bundle screen in place of the whole page (#1314): the site list did not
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
  const screen = element("div", "crash stale m-auto max-w-[48rem] overflow-y-auto p-8", "");
  screen.setAttribute("role", "alert");
  screen.append(
    element("h1", "mb-aula-4 text-[1.25rem] font-semibold", strings.crash.staleTitle),
    element("p", "message whitespace-pre-wrap text-error", strings.crash.staleMessage),
  );
  const reload = element(
    "button",
    "reload rounded-m border-0 bg-accent px-[calc(var(--aula-space-4)_+_var(--aula-space-1))] py-aula-2 text-page-bg",
    strings.crash.reload,
  );
  reload.addEventListener("click", () => {
    actions.reload();
  });
  const buttons = element(
    "div",
    "buttons mt-[calc(var(--aula-space-4)_+_var(--aula-space-2))] flex items-center gap-aula-3",
    "",
  );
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

/** Puts the error screen of `crash` in place of the whole page. When a file of the player did not
 * load, the message starts with what the person can do. Gives the function that writes
 * the report of the block again (after an error that came later). */
export function showCrash(document: Document, crash: Crash, actions: CrashActions, strings: UiStrings): () => void {
  // A box with no box of its own (`contents`): the screen lays out in the body, as before.
  const box = document.createElement("div");
  box.className = "contents";
  document.body.replaceChildren(box);
  const root = createRoot(box);
  const paint = (): void => {
    flushSync(() => {
      root.render(
        createElement(CrashScreen, {
          crash:
            crash.fileMissing === true
              ? { ...crash, message: `${strings.crash.fileDidNotLoad}\n${crash.message}` }
              : crash,
          report: actions.report(),
          strings: {
            ...strings.crash,
            atPlace: (place) => fill(strings.crash.atPlace, { place }),
          },
          reload: () => {
            actions.reload();
          },
          copy: (text) => actions.copy(text),
        }),
      );
    });
  };
  paint();
  return paint;
}
