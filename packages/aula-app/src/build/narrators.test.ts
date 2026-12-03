import type { Narrator } from "@beff/aula-narration";
import { expect, test } from "vitest";

import { buildNarrator } from "./narrators.ts";

/** A timer that never runs: no step is slow. */
const NO_TIMER = { after: () => () => undefined };

test("the build waits for the narrator that the page made, and its steps go to the status line", async () => {
  let status: ((step: string) => void) | null = null;
  const voice: Narrator = {
    id: "voice",
    speak: () => {
      status?.("starting the voice");
      return Promise.resolve({ samples: new Float32Array(1), sampleRate: 10, words: [] });
    },
    time: () => Promise.resolve({ samples: 1, sampleRate: 10, words: [] }),
    onStatus: (changed) => {
      status = changed;
    },
  };
  const narrator = buildNarrator({ open: () => voice, timer: NO_TIMER });
  const steps: string[] = [];
  narrator.onStatus((step) => steps.push(step));
  const current = narrator.current();
  narrator.set({ id: "voice", port: new MessageChannel().port1 });
  const chosen = await current;
  expect(chosen.id).toBe("voice");
  await chosen.speak("Hello.", 1);
  expect(steps).toContain("starting the voice");
  expect(() => {
    narrator.set({ id: "voice", port: new MessageChannel().port1 });
  }).toThrow("the narrator is made already");
});
