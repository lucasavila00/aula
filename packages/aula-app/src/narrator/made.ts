// The narrator of the page. The page makes it when it opens and gives it to the build worker
// (src/build/narrators.ts). aula has one narrator, aula-voice, in a worker of the page
// (aula-voice-worker.ts, start.ts), in both builds. Its worker starts when it is made, so its
// download runs while the page loads and builds the project, not after the person presses play.

import { aulaVoiceId } from "@beff/aula-narration";

import { narratorWorker } from "./start.ts";

/** The narrator that the page made, for the build worker: the identity of its voice
 * (`Narrator.id`) and the port to its worker (start.ts, port.ts). */
export interface MadeNarrator {
  id: string;
  port: MessagePort;
}

/** Makes the narrator of the build. */
export function makeNarrator(Worker: new (url: URL, options: WorkerOptions) => Worker): MadeNarrator {
  return {
    id: aulaVoiceId("wasm"),
    port: narratorWorker(() => new Worker(new URL("./aula-voice-worker.ts", import.meta.url), { type: "module" })),
  };
}
