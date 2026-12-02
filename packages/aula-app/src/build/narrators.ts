// The narrator in the build worker: the one that the page made (src/narrator/made.ts). The
// narrator of the page's server is the narration API (narrator/http.ts). A narrator in the
// browser is the port to its worker (narrator/port.ts). The build waits for it at the start of
// each pass.
//
// The narrator's steps go through `watchSteps` (@beff/aula-narration's steps.ts): a step that
// takes long gets "longer than usual". Each step goes to the build's status line.

import { type Narrator, type StepTimer, watchSteps } from "@beff/aula-narration";
import type { ChosenNarrator } from "@beff/aula-project";

import type { MadeNarrator } from "../narrator/made.ts";

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** What the narrator of the build worker uses. */
interface NarratorEnv {
  /** The narrator of a narrator that the page made: over its link. */
  open(made: MadeNarrator): Narrator;
  /** Tells when a step takes longer than usual. */
  timer: StepTimer;
}

/** The narrator that the page gave. */
export interface BuildNarrator extends ChosenNarrator {
  /** Gives the build the narrator that the page made. */
  set(made: MadeNarrator): void;
}

export function buildNarrator(env: NarratorEnv): BuildNarrator {
  const given = Promise.withResolvers<Narrator>();
  let made = false;
  let status: (status: string) => void = quiet;
  return {
    set: (narrator) => {
      if (made) throw new Error("the narrator is made already");
      made = true;
      const inner = env.open(narrator);
      const watched = watchSteps(inner, env.timer, (step) => {
        status(step);
      });
      given.resolve({ id: inner.id, speak: watched, time: (text, speed) => inner.time(text, speed), onStatus: quiet });
    },
    current: () => given.promise,
    onStatus: (listener) => {
      status = listener;
    },
  };
}
