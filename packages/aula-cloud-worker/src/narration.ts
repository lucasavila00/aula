// The narration of `cloud/voice` (ADR 03): Cloudflare AI speaks it through the `AI` binding of the
// install, and the build of a commit makes each finished cue that R2 does not have.
//
// The step `narration` of a build runs `aula narrate http://narration` in the Container. The
// Container has no Internet: the Worker answers http://narration/ (`Narration`):
//
// | Request | Answer |
// | --- | --- |
// | `GET /voice` | The voice of the cue keys: `cloud/voice`, the model and the voice of the install. |
// | `POST /cues` with `{ build, cues }` | `{ missing }`: the hashes whose cue R2 does not have. |
// | `POST /speech` with a sentence | Its speech from Cloudflare AI, a WAV file. 502 with the error of a failed call. |
// | `PUT /cue/<hash>` | Stores the finished cue at `cues/<hash>` in R2: only a hash of `missing`. |
//
// R2 keeps each finished cue at `cues/<hash>` for every commit, video and project of the install:
// a cue is made one time. The player reads it at `/s/<site>/aula-cue/<hash>` on the media origin.
// A new `CLOUD_VOICE` changes the keys.
//
// `aula-cloud wrangler --dev` binds `AI` to `DevAI`, an entrypoint of this Worker: it answers a
// tone (60 ms for each character), logs each call, and fails a text with the word `xyzzy`. The code
// of the Worker is the same in dev and in a deploy.

import { WorkerEntrypoint } from "cloudflare:workers";

import type { Env } from "./env.ts";

/** The model of `cloud/voice`: one model for every language of aula. */
const MODEL = "google/gemini-3.8-flash-tts";
/** The voice of the model when `.env` has no `CLOUD_VOICE`. */
const DEFAULT_VOICE = "Kore";
/** The samples a second of the voices of aula, and of a raw PCM speech with no rate. */
const RATE = 24_000;
/** The largest finished cue that the Worker stores: 50 MB. */
const MAX_CUE_BYTES = 50_000_000;
/** The hash of a cue key. */
export const CUE_HASH = /^[0-9a-f]{64}$/;

/** The voice of the model that speaks: `CLOUD_VOICE` of `.env`, or `Kore`. */
const modelVoice = (env: Env): string => {
  const voice = env.CLOUD_VOICE?.trim();
  return voice == null || voice === "" ? DEFAULT_VOICE : voice;
};

/** The voice of the cue keys of the install: the voice, the model and the voice of the model. */
export const cueVoice = (env: Env): string => `cloud/voice:${MODEL}:${modelVoice(env)}`;

/** The key of a finished cue in R2. */
export const cueKey = (hash: string): string => `cues/${hash}`;

/** A WAV file of 16-bit mono PCM: `pcm` (little-endian) at `rate`. */
function pcmWav(pcm: Uint8Array, rate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + pcm.length);
  const view = new DataView(out.buffer);
  const ascii = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

/** The bytes of a base64 text. */
const base64Bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** The speech of an answer of the model as a WAV file: a data URL of a WAV file, or of raw 16-bit
 * PCM (`audio/l16`, little-endian, at its `rate`), or the URL of a WAV file. */
async function speechWav(answer: unknown): Promise<Uint8Array<ArrayBuffer>> {
  const audio: unknown = Reflect.get(Object(answer), "audio");
  if (typeof audio !== "string") throw new Error(`${MODEL} gave no audio`);
  if (!audio.startsWith("data:")) {
    const response = await fetch(audio);
    if (!response.ok) throw new Error(`the audio of ${MODEL}: HTTP ${String(response.status)}`);
    return new Uint8Array(await response.arrayBuffer());
  }
  const comma = audio.indexOf(",");
  const type = audio.slice("data:".length, comma).toLowerCase();
  const bytes = base64Bytes(audio.slice(comma + 1));
  if (!type.startsWith("audio/l16") && !type.startsWith("audio/pcm")) return bytes;
  const rate = Number(/rate=(\d+)/.exec(type)?.[1] ?? RATE);
  return pcmWav(bytes, rate);
}

/** The narration service of the Container of a build (http://narration/): see the top of this
 * file. `builder` is the Durable Object of the build, which keeps its progress. */
export class Narration extends WorkerEntrypoint<Env, { builder: string }> {
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const builder = this.env.BUILDER.get(this.env.BUILDER.idFromString(this.ctx.props.builder));
    if (request.method === "GET" && url.pathname === "/voice") return new Response(cueVoice(this.env));
    if (request.method === "POST" && url.pathname === "/cues") {
      const body: unknown = await request.json();
      const build: unknown = Reflect.get(Object(body), "build");
      const cues: unknown = Reflect.get(Object(body), "cues");
      if (typeof build !== "string" || !Array.isArray(cues) || !cues.every((hash) => CUE_HASH.test(String(hash)))) {
        return new Response("give { build, cues } with the hash of each cue\n", { status: 400 });
      }
      const hashes = cues.map(String);
      const missing: string[] = [];
      for (const hash of hashes) if ((await this.env.BUNDLES.head(cueKey(hash))) == null) missing.push(hash);
      await builder.narrationCues(build, hashes.length, missing);
      return Response.json({ missing });
    }
    if (request.method === "POST" && url.pathname === "/speech") {
      const text = await request.text();
      const spoken = await speak(this.env, text);
      if ("failed" in spoken) return new Response(`${spoken.failed}\n`, { status: 502 });
      return new Response(spoken.wav, { headers: { "Content-Type": "audio/wav" } });
    }
    const hash = /^\/cue\/([0-9a-f]{64})$/.exec(url.pathname)?.[1];
    if (request.method === "PUT" && hash != null) {
      if (!(await builder.expectsCue(hash))) {
        return new Response("the build did not ask for this cue\n", { status: 403 });
      }
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length > MAX_CUE_BYTES) return new Response("the cue is too large\n", { status: 413 });
      // R2 is immutable (ADR 33): the Worker writes a cue only when its key is free. The same key
      // with other bytes fails the step.
      const stored = await this.env.BUNDLES.put(cueKey(hash), bytes, {
        httpMetadata: { contentType: "application/octet-stream" },
        onlyIf: new Headers({ "If-None-Match": "*" }),
      });
      if (stored == null) {
        const kept = await this.env.BUNDLES.get(cueKey(hash));
        const same = kept != null && sameBytes(new Uint8Array(await kept.arrayBuffer()), bytes);
        if (!same) return new Response(`R2 has the cue ${hash} with other bytes\n`, { status: 409 });
      }
      await builder.narratedCue(hash);
      return new Response(null, { status: 204 });
    }
    return new Response("the Container may only ask for the narration of cloud/voice\n", { status: 403 });
  }
}

/** Whether `a` and `b` have the same bytes. */
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, at) => byte === b[at]);

/** The speech of `text` from the `AI` binding as a WAV file, or the error of the call. */
async function speak(env: Env, text: string): Promise<{ wav: Uint8Array<ArrayBuffer> } | { failed: string }> {
  try {
    return { wav: await speechWav(await env.AI.run(MODEL, { text, voice: modelVoice(env) })) };
  } catch (error) {
    return { failed: `Cloudflare AI (${MODEL}): ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** The tone of `DevAI`: 60 ms for each character of the text. */
const DEV_MS_PER_CHARACTER = 60;
/** The word that makes `DevAI` fail, for the test of a failed call. */
const DEV_FAIL = /xyzzy/i;

/** The `AI` binding of `aula-cloud wrangler --dev`: `run()` answers a tone as a WAV data URL, and
 * logs each call (`aula-cloud dev AI call`). A text with the word `xyzzy` fails. */
export class DevAI extends WorkerEntrypoint<Env> {
  run(model: string, input: { readonly text: string; readonly voice?: string | null | undefined }): { audio: string } {
    console.log(JSON.stringify({ message: "aula-cloud dev AI call", model, voice: input.voice, text: input.text }));
    if (DEV_FAIL.test(input.text)) throw new Error(`the dev AI fails the text "${input.text}"`);
    const count = Math.round((RATE * DEV_MS_PER_CHARACTER * input.text.length) / 1000);
    const pcm = new Uint8Array(count * 2);
    const view = new DataView(pcm.buffer);
    for (let i = 0; i < count; i++) {
      // A tone of 220 Hz that rises and falls with each character, so the warp has a shape to follow.
      const envelope = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / ((RATE * DEV_MS_PER_CHARACTER) / 1000));
      view.setInt16(i * 2, Math.round(8000 * envelope * Math.sin((2 * Math.PI * 220 * i) / RATE)), true);
    }
    const wav = pcmWav(pcm, RATE);
    let binary = "";
    for (const byte of wav) binary += String.fromCharCode(byte);
    return { audio: `data:audio/wav;base64,${btoa(binary)}` };
  }
}
