// The voice of aula-cloud (ADR 03, ADR 32): one voice for each language, in the voice registry of
// aula (`cloud-aura2/pandora`, `cloud-aura2/aquila`, `cloud-gemini/kore`). Cloudflare AI speaks it
// through the `AI` binding of the install, and the build of a commit makes each finished cue that
// R2 does not have.
//
// The phase `narration` of `aula build --narration http://narration` runs in the Container. The
// Container has no Internet: the Worker answers http://narration/ (`Narration` of
// narration-worker.ts):
//
// | Request | Answer |
// | --- | --- |
// | `POST /start` with `{ contract, aula, language }` | `{ narrator, cueVoice }`: the voice id of the language of the install (the page data and the host data name it) and the voice of the cue keys (the voice id, the model and the speaker). 409 with one line for another contract or another language. |
// | `POST /cues` with `{ cues }` | `{ missing }`: the hashes whose cue R2 does not have. |
// | `POST /speech` with a sentence | Its speech from Cloudflare AI, a WAV file at the rate of the model. 502 with the error of a failed call. |
// | `PUT /cue/<hash>` | Stores the finished cue at `cues/<hash>` in R2: only a hash of `missing`. |
//
// The Worker gives the speech as the model gives it; it only frames a raw PCM answer (`audio/l16`)
// as a WAV file. The engine in the Container reads the WAV file and resamples it to the rate of the
// voices (`speech-wav` of the engine, ADR 21): the Worker keeps no second copy of that logic.
//
// R2 keeps each finished cue at `cues/<hash>` for every commit, video and project of the install:
// a cue is made one time. The player reads it at `/s/<site>/aula-cue/<hash>` on the media origin
// (`cueFolder` of the host data).
// The model and the speaker are in the voice string, so a new pick in the table changes the keys.
//
// `aula-cloud wrangler --dev` binds `AI` to `DevAI`, an entrypoint of this Worker
// (narration-worker.ts): it answers a tone (60 ms for each character), logs each call, and fails a
// text with the word `xyzzy`. The code of the Worker is the same in dev and in a deploy.

import type { Capabilities } from "@beff/diy";
import type { FetchCapability } from "./capabilities.ts";

/** The voice of one language: its id in the voice registry of aula, a model of Cloudflare AI and
 * a speaker of that model. */
export interface CloudVoice {
  readonly id: string;
  readonly model: string;
  readonly speaker: string;
}

/** The language of an install, as `language` of `aula-cloud.jsonc` gives it. */
export type CloudLanguage = "en" | "es" | "pt-BR";

/** The hard-wired table `language → { id, model, speaker }`: the same for every install. A new
 * pick (a better model or another speaker) is a one-row change, and a new speaker is a new voice
 * of the registry of aula (crates/aula-site/src/voices.rs). The id, the model and the speaker are
 * in the cue key, so a new pick makes new cues at the next build of each commit. */
export const VOICE_TABLE: Readonly<Record<CloudLanguage, CloudVoice>> = {
  en: { id: "cloud-aura2/pandora", model: "@cf/deepgram/aura-2-en", speaker: "pandora" },
  es: { id: "cloud-aura2/aquila", model: "@cf/deepgram/aura-2-es", speaker: "aquila" },
  "pt-BR": { id: "cloud-gemini/kore", model: "google/gemini-3.8-flash-tts", speaker: "Kore" },
};

/** The narration environment: the language of the install and the `AI` binding. */
export interface NarrationEnv {
  readonly AULA_LANGUAGE?: string | null | undefined;
  readonly AI: {
    run(
      model: string,
      input: Readonly<Record<string, string>>,
      options?: { readonly returnRawResponse?: boolean | null | undefined } | null | undefined,
    ): unknown;
  };
}

/** The samples a second of the voices of aula, and of a raw PCM speech with no rate. */
export const RATE = 24_000;
/** The hash of a cue key. */
export const CUE_HASH = /^[0-9a-f]{64}$/;

/** Whether `language` is one of the languages of `VOICE_TABLE`. */
function isCloudLanguage(language: string): language is CloudLanguage {
  return Object.hasOwn(VOICE_TABLE, language);
}

/** The model and the speaker of `language`, or an error when the table has no row for it. */
function voiceForLanguage(language: string | null | undefined): CloudVoice {
  if (language == null || !isCloudLanguage(language)) {
    throw new Error(
      `the language ${JSON.stringify(language)} has no voice of aula-cloud: give en, es or pt-BR in aula-cloud.jsonc`,
    );
  }
  return VOICE_TABLE[language];
}

/** The model and the speaker of the language of the install. */
function voiceOf(env: Pick<NarrationEnv, "AULA_LANGUAGE">): CloudVoice {
  return voiceForLanguage(env.AULA_LANGUAGE);
}

/** The voice of the cue keys of the install: the voice id, the model and the speaker of its
 * language. */
export const cueVoice = (env: Pick<NarrationEnv, "AULA_LANGUAGE">): string => {
  const { id, model, speaker } = voiceOf(env);
  return `${id}:${model}:${speaker}`;
};

/** The voice id of the install: the voice of its language in the registry of aula. */
export const narratorId = (env: Pick<NarrationEnv, "AULA_LANGUAGE">): string => voiceOf(env).id;

/** The key of a finished cue in R2. */
export const cueKey = (hash: string): string => `cues/${hash}`;

/** The input of an Aura-2 model: WAV at the rate the model gives. */
const aura2Input = (text: string, speaker: string): Readonly<Record<string, string>> => ({
  text,
  speaker,
  encoding: "linear16",
  container: "wav",
});

/** The input of the Gemini TTS model: `voice` is its speaker. */
const geminiInput = (text: string, speaker: string): Readonly<Record<string, string>> => ({
  text,
  voice: speaker,
});

/** One adapter for the input shape of each model: its input, and whether its call answers raw
 * bytes (a Response of the WAV) rather than a JSON answer with the audio. */
interface ModelAdapter {
  readonly input: (text: string, speaker: string) => Readonly<Record<string, string>>;
  readonly raw: boolean | null | undefined;
}

/** The adapter of each model of `VOICE_TABLE`. */
const MODEL_ADAPTERS: Readonly<Record<string, ModelAdapter>> = {
  "@cf/deepgram/aura-2-en": { input: aura2Input, raw: true },
  "@cf/deepgram/aura-2-es": { input: aura2Input, raw: true },
  "google/gemini-3.8-flash-tts": { input: geminiInput, raw: null },
};

/** A WAV file of 16-bit mono PCM: `pcm` (little-endian) at `rate`. */
export function pcmWav(pcm: Uint8Array, rate: number): Uint8Array<ArrayBuffer> {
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

/** The bytes of a text that is a data URL (audio/wav, or raw PCM `audio/l16` at its `rate`), the
 * URL of a WAV file, a base64 answer, or a binary string. */
async function audioBytesOfString(
  capabilities: Capabilities<FetchCapability>,
  audio: string,
  model: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (audio.startsWith("data:")) {
    const comma = audio.indexOf(",");
    if (comma < 0) throw new Error(`${model} gave a data URL with no comma`);
    const type = audio.slice("data:".length, comma).toLowerCase();
    const bytes = base64Bytes(audio.slice(comma + 1));
    if (!type.startsWith("audio/l16") && !type.startsWith("audio/pcm")) return bytes;
    const rate = Number(/rate=(\d+)/.exec(type)?.[1] ?? RATE);
    return pcmWav(bytes, rate);
  }
  if (/^https?:\/\//i.test(audio)) {
    const response = await capabilities.http(audio);
    if (!response.ok) throw new Error(`the audio of ${model}: HTTP ${String(response.status)}`);
    return new Uint8Array(await response.arrayBuffer());
  }
  if (audio.startsWith("RIFF")) {
    const bytes = new Uint8Array(audio.length);
    for (let i = 0; i < audio.length; i++) bytes[i] = audio.charCodeAt(i) & 0xff;
    return bytes;
  }
  return base64Bytes(audio);
}

/** The WAV bytes of an answer of the model: a Response (raw audio or JSON), bytes, a stream, a
 * data URL, a URL, or an object with an `audio` string. */
async function answerBytes(
  capabilities: Capabilities<FetchCapability>,
  answer: unknown,
  model: string,
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof answer === "string") return audioBytesOfString(capabilities, answer, model);
  if (answer instanceof Response) {
    if (!answer.ok) throw new Error(`${model} answered HTTP ${String(answer.status)}`);
    const type = answer.headers.get("content-type")?.toLowerCase() ?? "";
    if (type.includes("json")) return answerBytes(capabilities, await answer.json(), model);
    return new Uint8Array(await answer.arrayBuffer());
  }
  if (answer instanceof ArrayBuffer) return new Uint8Array(answer.slice(0));
  if (answer instanceof ReadableStream) return new Uint8Array(await new Response(answer).arrayBuffer());
  if (ArrayBuffer.isView(answer)) {
    return new Uint8Array(new Uint8Array(answer.buffer, answer.byteOffset, answer.byteLength));
  }
  if (typeof answer === "object" && answer != null) {
    const audio: unknown = Reflect.get(Object(answer), "audio");
    if (typeof audio === "string") return audioBytesOfString(capabilities, audio, model);
  }
  throw new Error(`${model} gave no audio`);
}

/** The speech of `text` from the `AI` binding, with the model and speaker of the language of the
 * install, as the WAV file of the model, or the error of the call. */
export async function speak(
  capabilities: Capabilities<FetchCapability>,
  env: NarrationEnv,
  text: string,
): Promise<{ readonly wav: Uint8Array<ArrayBuffer> } | { readonly failed: string }> {
  let pick: CloudVoice | null | undefined = undefined;
  try {
    pick = voiceOf(env);
    const adapter = MODEL_ADAPTERS[pick.model];
    if (adapter == null) throw new Error(`there is no adapter for the model ${pick.model}`);
    const input = adapter.input(text, pick.speaker);
    const answer =
      adapter.raw === true
        ? await env.AI.run(pick.model, input, { returnRawResponse: true })
        : await env.AI.run(pick.model, input);
    return { wav: await answerBytes(capabilities, answer, pick.model) };
  } catch (error) {
    const who = pick == null ? "Cloudflare AI" : `Cloudflare AI (${pick.model})`;
    return { failed: `${who}: ${error instanceof Error ? error.message : String(error)}` };
  }
}
