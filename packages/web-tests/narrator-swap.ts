// The fake narrators of the tests take the place of the page's narrator on the port of the build.
// The page starts the build as a task of its worker pool (aula-player's services.ts): the task's
// argument has the port to the page's narrator, which runs each speech as a task on the pool. The init
// script `narratorSwap` changes that argument: the build gets a port to `window.aulaNarrator` (a
// fake that a second init script sets), and the page's narrator gets no request. So the workers
// of the speech never start, and CI downloads no model. The build and the render are real.
//
// The fake gets the port of the build (the requests `NarratorRequest` of narrator/protocol.ts, and it answers `speech` or
// `error`), and the page's own narrator port (`real`), which a
// relay can use.
//
// Playwright serializes each init script into the page: it uses nothing from this module.

import type { BrowserContext, Page } from "@playwright/test";

declare global {
  interface Window {
    /** The fake narrator: it answers the requests of the build on `port`. */
    aulaNarrator?: ((port: MessagePort, real: MessagePort) => void) | null | undefined;
  }
}

/** The init script that gives the build the port of `window.aulaNarrator`. */
export function narratorSwap(): void {
  Object.defineProperty(window, "Worker", {
    value: new Proxy(Worker, {
      construct: (real, args: [URL | string, (WorkerOptions | null | undefined)?]) => {
        const worker: Worker = Reflect.construct(real, args);
        if (args[1]?.name !== "aula-pool") return worker;
        const post = worker.postMessage.bind(worker);
        Object.defineProperty(worker, "postMessage", {
          value: (
            message: {
              kind?: string | null | undefined;
              module?: string | null | undefined;
              name?: string | null | undefined;
              arg?: { narrator?: MessagePort | null | undefined } | null | undefined;
            },
            transfer: Transferable[],
          ) => {
            const narrator = message.arg?.narrator;
            const fake = window.aulaNarrator;
            const open = message.kind === "task" && message.module === "build" && message.name === "open";
            if (!open || !narrator || !fake) {
              post(message, transfer);
              return;
            }
            const channel = new MessageChannel();
            fake(channel.port1, narrator);
            post({ ...message, arg: { ...message.arg, narrator: channel.port2 } }, [
              ...transfer.filter((item) => item !== narrator),
              channel.port2,
            ]);
          },
        });
        return worker;
      },
    }),
  });
}

/** Puts the fake narrator `script` (it sets `window.aulaNarrator`) in the pages of `target`, with
 * its argument `arg` (the milliseconds of a speech of `fastNarrators`). */
export async function fakeNarrator(
  target: Page | BrowserContext,
  script: (arg: number) => void,
  arg: number,
): Promise<void> {
  await target.addInitScript(narratorSwap);
  await target.addInitScript(script, arg);
}
