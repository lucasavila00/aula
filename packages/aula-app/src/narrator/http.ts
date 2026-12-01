// The narrator of `aula web`: the `POST /speak` API of the server that serves the page (a
// `SpeakRequest` in, a `SpeakAnswer` out: see @beff/aula-narration's src/speak.ts).
//
// The server starts its model on its first text, under the heavy lock. Until its first answer,
// the step (@beff/aula-narration's steps.ts) is the start. After it, there is no step.

import { kokoroId, type Narrator, type SpeakRequest, type Speech, timingOf } from "@beff/aula-narration";

import { Parsers } from "../parsers.ts";

/** The part of `fetch` this module uses. */
export type PostJson = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<Response>;

/** The step until the server's first answer. */
export const SERVER_START = "starting the narrator on this computer";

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
  const speak = async (text: string, speed: number): Promise<Speech> => {
    if (!started) changed(SERVER_START);
    const response = await fetch("/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, speed } satisfies SpeakRequest),
    });
    if (!response.ok) throw new Error(`the narrator: HTTP ${String(response.status)} ${await response.text()}`);
    const answer = Parsers.SpeakAnswer.parse(await response.json());
    if (!started) {
      started = true;
      changed("");
    }
    return { samples: floats(answer.samples), sampleRate: answer.sample_rate, words: answer.words };
  };
  return {
    id: kokoroId("server"),
    speak,
    time: async (text, speed) => timingOf(await speak(text, speed)),
    onStatus: (listener) => {
      changed = listener;
    },
  };
}
