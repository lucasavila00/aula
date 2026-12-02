// The narrator of `aula web`: the `POST /speak` and `POST /time` API of the server that serves
// the page (a `SpeakRequest` in, a `SpeakAnswer` or a `TimeAnswer` out: see
// @beff/aula-narration's src/speak.ts).
//
// The server starts its model on its first speech, under the heavy lock. Until its first
// answer, the step (@beff/aula-narration's steps.ts) is the start. After it, there is no step.

import { type Narrator, SERVER_NARRATOR_ID, type SpeakRequest, type Speech } from "@beff/aula-narration";

import { Parsers } from "../parsers.ts";

/** The part of `fetch` this module uses. */
export type PostJson = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<Response>;

/** The step until the server's first speech. */
const SERVER_START = "starting the narrator on this computer";

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** The samples of base64 32-bit little-endian floats. */
function floats(base64: string): Float32Array {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from({ length: bytes.length >> 2 }, (_, i) => view.getFloat32(i * 4, true));
}

/** The narrator of the page's server. */
export function httpNarrator(fetch: PostJson): Narrator {
  let changed: (status: string) => void = quiet;
  let started = false;
  const post = async (route: string, text: string, speed: number): Promise<unknown> => {
    const response = await fetch(route, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, speed } satisfies SpeakRequest),
    });
    if (!response.ok) throw new Error(`the narrator: HTTP ${String(response.status)} ${await response.text()}`);
    return response.json();
  };
  return {
    id: SERVER_NARRATOR_ID,
    speak: async (text, speed): Promise<Speech> => {
      if (!started) changed(SERVER_START);
      const answer = Parsers.SpeakAnswer.parse(await post("/speak", text, speed));
      if (!started) {
        started = true;
        changed("");
      }
      return { samples: floats(answer.samples), sampleRate: answer.sample_rate, words: answer.words };
    },
    time: async (text, speed) => {
      const answer = Parsers.TimeAnswer.parse(await post("/time", text, speed));
      return { samples: answer.samples, sampleRate: answer.sample_rate, words: answer.words };
    },
    onStatus: (listener) => {
      changed = listener;
    },
  };
}
