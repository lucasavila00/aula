// The player's error screen. An error that no code
// handles goes up to the one handler of the page (the `error` and `unhandledrejection` events of
// the window, and the errors of the narrator workers). The handler stops the app and puts the
// error screen of aula-ui (`CrashScreen`, the same screen as the aula-cloud web app) in place of
// the page, in the language of the page. The app does not go on in a broken state.
//
// A worker with the engine (the build, the cues, the frames) makes the diagnostic of its error
// with the engine, as a command does (pool/worker-crash.ts), and posts the crash to the page
// (`CrashError` of aula-ui). The page has no engine: an error of its own has the place that the
// browser's `error` event gives, and the stack as the browser wrote it. This file is of the page
// only: a worker does not import it (it has React).

import type { Crash } from "aula-ui/crash";
import { CrashScreen } from "aula-ui/crash-screen";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { fill, type UiStrings } from "./ui-catalog/index.ts";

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
  // A box with no box of its own (`contents`): the screen lays out in the body, as before.
  const box = document.createElement("div");
  box.className = "contents";
  // The stylesheet is at the end of the body (vite.ts): it stays.
  for (const part of document.body.querySelectorAll(":scope > :not(link)")) part.remove();
  document.body.prepend(box);
  const root = createRoot(box);
  const paint = (): void => {
    flushSync(() => {
      root.render(
        createElement(CrashScreen, {
          crash,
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
