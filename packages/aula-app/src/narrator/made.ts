// The narrator of the page, by build. The page makes it when it opens and gives it to the build
// worker (src/build/narrators.ts). aula has one narrator, aula-voice:
// - in the build of `aula web`, the narration API of the page's server (http.ts): the CLI's
//   aula-voice speaks, and the browser downloads no model;
// - in the Pages build, aula-voice in a worker of the page (aula-voice-worker.ts, start.ts).
// A narrator in the browser starts its worker when it is made, so its download runs while the
// page loads and builds the project, not after the person presses play.

import { aulaVoiceId, SERVER_NARRATOR_ID } from "@beff/aula-narration";

import { narratorWorker } from "./start.ts";

/** How the build worker reaches the narrator: the narration API of the page's server (http.ts),
 * or the port to a narrator worker that the page started (start.ts, port.ts). */
type NarratorLink = { kind: "server" } | { kind: "worker"; port: MessagePort };

/** The narrator that the page made, for the build worker: the identity of its voice
 * (`Narrator.id`) and its link. */
export interface MadeNarrator {
  id: string;
  link: NarratorLink;
}

/** Makes the narrator of the build: `server` is true in the build of `aula web`. */
export function makeNarrator(server: boolean, Worker: new (url: URL, options: WorkerOptions) => Worker): MadeNarrator {
  if (server) return { id: SERVER_NARRATOR_ID, link: { kind: "server" } };
  return {
    id: aulaVoiceId("wasm"),
    link: {
      kind: "worker",
      port: narratorWorker(() => new Worker(new URL("./aula-voice-worker.ts", import.meta.url), { type: "module" })),
    },
  };
}
