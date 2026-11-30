// The narrator as a Kokoro server at a URL: `POST <url>/speak` with `{"text", "speed"}`
// answers the samples (32-bit little-endian floats, base64) at `sample_rate` and the word
// times. `lonim web` is such a server (Kokoro on MLX on Apple Silicon); the Pages build uses
// it when its address has `?narrator=<url>`.

import type { NarratorLike } from "../capabilities.ts";
import { Parsers } from "../parsers.ts";

/** The part of `fetch` this module uses. */
export type PostJson = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string }) => Promise<Response>;

/** The JSON answer of `POST /speak`. */
export interface SpeakAnswer {
  sample_rate: number;
  /** Base64 of the samples, 32-bit little-endian floats. */
  samples: string;
  words: { text: string; char: number; start: number; end: number }[];
}

/** The samples of base64 32-bit little-endian floats. */
export function floats(base64: string): Float32Array {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from({ length: bytes.length >> 2 }, (_, i) => view.getFloat32(i * 4, true));
}

/** The narrator of the Kokoro server at `url`. */
export function httpNarrator(fetch: PostJson, url: string): NarratorLike {
  const base = url.replace(/\/+$/, "");
  return {
    status: () => "",
    speak: async (text, speed) => {
      const response = await fetch(`${base}/speak`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, speed }),
      });
      if (!response.ok) throw new Error(`the narrator at ${base}: HTTP ${String(response.status)} ${await response.text()}`);
      const answer = Parsers.SpeakAnswer.parse(await response.json());
      return { samples: floats(answer.samples), sampleRate: answer.sample_rate, words: answer.words };
    },
  };
}
