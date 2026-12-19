// The Worker entrypoints of the narration of `cloud/voice` (narration.ts): the service in the
// Container (`Narration`), and the `AI` binding of `aula-cloud wrangler --dev` (`DevAI`).

import { WorkerEntrypoint } from "cloudflare:workers";

import { CUE_HASH, cueKey, cueVoice, pcmWav, RATE, speak } from "./narration.ts";
import type { Env } from "./env.ts";

/** The largest finished cue that the Worker stores: 50 MB. */
const MAX_CUE_BYTES = 50_000_000;
/** The tone of `DevAI`: 60 ms for each character of the text. */
const DEV_MS_PER_CHARACTER = 60;
/** The word that makes `DevAI` fail, for the test of a failed call. */
const DEV_FAIL = /xyzzy/i;

/** The input of `DevAI.run`: the text and the speaker (the field `speaker` of Aura-2, or `voice`
 * of Gemini). */
interface DevAIInput {
  readonly text: string;
  readonly speaker?: string | null | undefined;
  readonly voice?: string | null | undefined;
}

/** The narration service of the Container of a build (http://narration/): see the top of
 * narration.ts. `builder` is the Durable Object of the build, which keeps its progress. */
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
      // R2 is immutable (ADR 33): the Worker writes a cue only when its key is free, and never
      // overwrites it. The model gives other bytes on each call, so when two builds made the same
      // cue at the same time, the first one that R2 stored is the cue of both.
      await this.env.BUNDLES.put(cueKey(hash), bytes, {
        httpMetadata: { contentType: "application/octet-stream" },
        onlyIf: new Headers({ "If-None-Match": "*" }),
      });
      await builder.narratedCue(hash);
      return new Response(null, { status: 204 });
    }
    return new Response("the Container may only ask for the narration of cloud/voice\n", { status: 403 });
  }
}

/** The `AI` binding of `aula-cloud wrangler --dev`: `run()` answers a tone as a WAV data URL, and
 * logs each call (`aula-cloud dev AI call`). A text with the word `xyzzy` fails. */
export class DevAI extends WorkerEntrypoint<Env> {
  run(model: string, input: DevAIInput): { readonly audio: string } {
    const speaker = input.speaker ?? input.voice;
    console.log(JSON.stringify({ message: "aula-cloud dev AI call", model, speaker, input, text: input.text }));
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
