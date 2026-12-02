// The narrators in the build worker: each narrator that the page made (src/narrator/choice.ts),
// and the chosen one. The build speaks with the chosen narrator, and reads it at the start of
// each pass. The narrator of the page's server is the narration API (narrator/http.ts). A
// narrator in the browser is the port to its worker (narrator/port.ts).
//
// Each narrator's steps go through `watchSteps` (@beff/aula-narration's steps.ts): a step that
// takes long gets "longer than usual". The state of each narrator (its step, and whether it spoke)
// goes back to the page for the setting, and the step of the chosen one goes to the build's status
// line.

import { type Narrator, type Speech, type StepTimer, watchSteps } from "@beff/aula-narration";
import type { ChosenNarrator } from "@beff/aula-project";

import type { NarratorState } from "../narrator/choice.ts";
import type { MadeNarrator } from "../narrator/options.ts";

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** What the narrators of the build worker use. */
interface NarratorsEnv {
  /** The narrator of a narrator that the page made: over its link. */
  open(made: MadeNarrator): Narrator;
  /** Tells when a step takes longer than usual. */
  timer: StepTimer;
  /** Called after each change of the state of a narrator: the page shows it. */
  changed(key: string, state: NarratorState): void;
}

/** The narrators that the page gave, and the chosen one. */
export interface BuildNarrators extends ChosenNarrator {
  /** A narrator that the page made, by the key of its option. */
  add(key: string, made: MadeNarrator): void;
  /** The chosen narrator, or null with the reason when no narrator runs here. */
  choose(key: string | null, note: string): void;
}

export function buildNarrators(env: NarratorsEnv): BuildNarrators {
  const made = new Map<string, Narrator>();
  const states = new Map<string, NarratorState>();
  let chosen: { key: string | null; note: string } | null = null;
  const first = Promise.withResolvers<void>();
  let status: (status: string) => void = quiet;

  const set = (key: string, change: Partial<NarratorState>): void => {
    const now = { step: "", ready: false, ...states.get(key), ...change };
    states.set(key, now);
    env.changed(key, now);
  };

  return {
    add: (key, given) => {
      if (made.has(key)) throw new Error(`the narrator ${key} is made already`);
      const inner = env.open(given);
      const watched = watchSteps(inner, env.timer, (step) => {
        set(key, { step });
        if (key === chosen?.key) status(step);
      });
      const speak = async (text: string, speed: number): Promise<Speech> => {
        const speech = await watched(text, speed);
        if (states.get(key)?.ready !== true) set(key, { ready: true });
        return speech;
      };
      made.set(key, { id: inner.id, speak, time: (text, speed) => inner.time(text, speed), onStatus: quiet });
    },
    choose: (key, note) => {
      chosen = { key, note };
      first.resolve();
      status(key === null ? "" : (states.get(key)?.step ?? ""));
    },
    current: async () => {
      await first.promise;
      const key = chosen?.key ?? null;
      const narrator = key === null ? undefined : made.get(key);
      if (narrator) return narrator;
      const note = chosen?.note ?? "";
      return {
        id: "none",
        speak: () => Promise.reject(new Error(note)),
        time: () => Promise.reject(new Error(note)),
        onStatus: quiet,
      };
    },
    onStatus: (listener) => {
      status = listener;
    },
  };
}
