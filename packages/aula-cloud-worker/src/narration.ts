// The install offers local voices from the engine and host voices from the install settings.
import type { Capabilities } from "@beff/diy";
import { VOICE_TABLE, type CloudVoice, type HostData, type NarratorPick } from "aula-cloud-core";
import { cloud } from "aula-engine/cloud";
import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import type { Env } from "./env.ts";

function enabled(env: Env) {
  const ids = env.CLOUD_VOICES?.split(",");
  return VOICE_TABLE.filter(
    (row) => env.AI != null && row.languages.includes(env.AULA_LANGUAGE ?? "") && (ids == null || ids.includes(row.id)),
  );
}

async function catalog(language: string, remote: readonly CloudVoice[]) {
  const local = (await cloud())
    .localVoices(language)
    .map(([id, name, description]) => ({ id, name, description, languages: [language], provider: "local" }));
  return [
    ...local,
    ...remote.map(({ id, name, description, languages, provider }) => ({ id, name, description, languages, provider })),
  ];
}

export async function voices(env: Env) {
  return await catalog(env.AULA_LANGUAGE ?? "", enabled(env));
}

export function invalidPick(
  video: string,
  pick: NarratorPick,
  cloudInitial: boolean,
  offered: readonly { id: string; provider: string }[],
): string | null | undefined {
  if (!pick.preNarrators.includes(pick.narrator)) return "the pre-narrators must include the initial narrator";
  for (const id of pick.preNarrators) {
    const voice = offered.find((row) => row.id === id);
    if (voice == null)
      return `the video ${video} asks for the narrator ${id}: choose a voice from voices. This install offers ${offered.map((row) => row.id).join(", ")}`;
    if (cloudInitial && id === pick.narrator && voice.provider === "local")
      return `the video ${video} sets cloud in aula.json: choose a cloud voice as the initial narrator`;
  }
  return null;
}

export function preparedVoices(picks: Record<string, NarratorPick>, offered: HostData["narration"]["narrators"]) {
  const used = new Set(Object.values(picks).flatMap((pick) => pick.preNarrators));
  return offered.filter((voice) => used.has(voice.id)).map(({ id, name, description }) => ({ id, name, description }));
}

/** Builds made before voice selection stored only IDs. Ignore install filters for these recordings. */
export async function recordedVoices(
  language: string,
  picks: Record<string, NarratorPick>,
  saved: HostData["narration"]["narrators"] | null | undefined,
) {
  return saved ?? preparedVoices(picks, await catalog(language, VOICE_TABLE));
}

export async function getNarrators(env: Env, pipeline: string): Promise<Record<string, NarratorPick>> {
  const saved = await env.BUNDLES.get(`pipelines/${pipeline}/picks.json`);
  return saved == null ? {} : await saved.json<Record<string, NarratorPick>>();
}

export const RATE = 24_000;
export const CUE_HASH = /^[0-9a-f]{64}$/;
export const cueKey = (hash: string): string => `aula-cue/${hash}`;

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

/** The speech of `text` from the `AI` binding, with the model and speaker selected for the
 * install, as the WAV file of the model, or the error of the call. */
export async function speak(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  voice: string,
  text: string,
): Promise<{ readonly wav: Uint8Array<ArrayBuffer> } | { readonly failed: string }> {
  let pick: CloudVoice | null | undefined = undefined;
  try {
    const ai = capabilities.bindings.AI;
    pick = enabled(capabilities.bindings).find((row) => row.id === voice);
    if (pick == null || ai == null)
      return { failed: `the install does not offer ${voice}: choose a voice from voices` };
    const adapter = MODEL_ADAPTERS[pick.model];
    if (adapter == null) throw new Error(`there is no adapter for the model ${pick.model}`);
    const input = adapter.input(text, pick.speaker);
    const answer =
      adapter.raw === true
        ? await ai.run(pick.model, input, { returnRawResponse: true })
        : await ai.run(pick.model, input);
    return { wav: await answerBytes(capabilities, answer, pick.model) };
  } catch (error) {
    const who = pick == null ? "Cloudflare AI" : `Cloudflare AI (${pick.model})`;
    return { failed: `${who}: ${error instanceof Error ? error.message : String(error)}` };
  }
}
