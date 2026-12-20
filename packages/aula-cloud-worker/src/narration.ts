// The voice `cloud/voice` (ADR 03, ADR 32): Cloudflare AI speaks it through the `AI` binding of
// the install, and the build of a commit makes each finished cue that R2 does not have.
//
// The phase `narration` of `aula build --narration http://narration` runs in the Container. The
// Container has no Internet: the Worker answers http://narration/ (`Narration` of
// narration-worker.ts):
//
// | Request | Answer |
// | --- | --- |
// | `GET /voice` | The voice of the cue keys: `cloud/voice`, the model and the speaker of the language of the install. |
// | `POST /cues` with `{ build, cues }` | `{ missing }`: the hashes whose cue R2 does not have. |
// | `POST /speech` with a sentence | Its speech from Cloudflare AI, a 24 kHz WAV file. 502 with the error of a failed call. |
// | `PUT /cue/<hash>` | Stores the finished cue at `cues/<hash>` in R2: only a hash of `missing`. |
//
// R2 keeps each finished cue at `cues/<hash>` for every commit, video and project of the install:
// a cue is made one time. The player reads it at `/s/<site>/aula-cue/<hash>` on the media origin.
// The model and the speaker are in the voice string, so a new pick in the table changes the keys.
//
// `aula-cloud wrangler --dev` binds `AI` to `DevAI`, an entrypoint of this Worker
// (narration-worker.ts): it answers a tone (60 ms for each character), logs each call, and fails a
// text with the word `xyzzy`. The code of the Worker is the same in dev and in a deploy.

/** One pick of the voice `cloud/voice`: a model of Cloudflare AI and a speaker of that model. */
export interface CloudVoice {
  readonly model: string;
  readonly speaker: string;
}

/** The language of an install, as `language` of `aula-cloud.jsonc` gives it. */
export type CloudLanguage = "en" | "es" | "pt-BR";

/** The hard-wired table `language → { model, speaker }`: the same for every install. A new pick
 * (a better model or another speaker) is a one-row change; the model and the speaker are in the
 * cue key, so a new pick makes new cues at the next build of each commit. */
export const VOICE_TABLE: Readonly<Record<CloudLanguage, CloudVoice>> = {
  en: { model: "@cf/deepgram/aura-2-en", speaker: "pandora" },
  es: { model: "@cf/deepgram/aura-2-es", speaker: "aquila" },
  "pt-BR": { model: "google/gemini-3.8-flash-tts", speaker: "Kore" },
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
      `the language ${JSON.stringify(language)} has no voice of cloud/voice: give en, es or pt-BR in aula-cloud.jsonc`,
    );
  }
  return VOICE_TABLE[language];
}

/** The model and the speaker of the language of the install. */
function voiceOf(env: Pick<NarrationEnv, "AULA_LANGUAGE">): CloudVoice {
  return voiceForLanguage(env.AULA_LANGUAGE);
}

/** The voice of the cue keys of the install: the voice, the model and the speaker of its language. */
export const cueVoice = (env: Pick<NarrationEnv, "AULA_LANGUAGE">): string => {
  const { model, speaker } = voiceOf(env);
  return `cloud/voice:${model}:${speaker}`;
};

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

/** A WAV file of 16-bit mono PCM from float samples at `rate`. */
function samplesWav(samples: Float32Array, rate: number): Uint8Array<ArrayBuffer> {
  const pcm = new Uint8Array(samples.length * 2);
  const view = new DataView(pcm.buffer);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(i * 2, Math.round(sample * 32_767), true);
  }
  return pcmWav(pcm, rate);
}

/** The bytes of a base64 text. */
const base64Bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** The bytes of a text that is a data URL (audio/wav, or raw PCM `audio/l16` at its `rate`), the
 * URL of a WAV file, a base64 answer, or a binary string. */
async function audioBytesOfString(audio: string, model: string): Promise<Uint8Array<ArrayBuffer>> {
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
    const response = await fetch(audio);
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
async function answerBytes(answer: unknown, model: string): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof answer === "string") return audioBytesOfString(answer, model);
  if (answer instanceof Response) {
    if (!answer.ok) throw new Error(`${model} answered HTTP ${String(answer.status)}`);
    const type = answer.headers.get("content-type")?.toLowerCase() ?? "";
    if (type.includes("json")) return answerBytes(await answer.json(), model);
    return new Uint8Array(await answer.arrayBuffer());
  }
  if (answer instanceof ArrayBuffer) return new Uint8Array(answer.slice(0));
  if (answer instanceof ReadableStream) return new Uint8Array(await new Response(answer).arrayBuffer());
  if (ArrayBuffer.isView(answer)) {
    return new Uint8Array(new Uint8Array(answer.buffer, answer.byteOffset, answer.byteLength));
  }
  if (typeof answer === "object" && answer != null) {
    const audio: unknown = Reflect.get(Object(answer), "audio");
    if (typeof audio === "string") return audioBytesOfString(audio, model);
  }
  throw new Error(`${model} gave no audio`);
}

/** One chunk of a RIFF file: its id, size and body offset. */
interface WavChunk {
  readonly id: string;
  readonly size: number;
  readonly body: number;
}

/** The chunks of the RIFF file `bytes`, from its 12-byte header. */
function* wavChunks(bytes: Uint8Array): Generator<WavChunk> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const id = (at: number): string => {
    let text = "";
    for (let i = 0; i < 4; i++) text += String.fromCharCode(bytes[at + i] ?? 0);
    return text;
  };
  let at = 12;
  while (at + 8 <= bytes.length) {
    const chunk: WavChunk = { id: id(at), size: view.getUint32(at + 4, true), body: at + 8 };
    yield chunk;
    at = chunk.body + chunk.size + (chunk.size % 2);
  }
}

/** The format of a WAV file. */
interface WavFormat {
  readonly code: number;
  readonly channels: number;
  readonly rate: number;
  readonly bits: number;
  readonly blockAlign: number;
}

/** The mono samples of `bytes`, a WAV file at its own rate, and that rate. */
function wavSamples(bytes: Uint8Array, model: string): { readonly rate: number; readonly samples: Float32Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at: number): string => {
    let text = "";
    for (let i = 0; i < 4; i++) text += String.fromCharCode(bytes[at + i] ?? 0);
    return text;
  };
  if (bytes.length < 12 || ascii(0) !== "RIFF" || ascii(8) !== "WAVE") {
    throw new Error(`the speech of ${model} is not a WAV file`);
  }
  let format: WavFormat | null | undefined = undefined;
  for (const chunk of wavChunks(bytes)) {
    const end = Math.min(chunk.body + chunk.size, bytes.length);
    if (chunk.id === "fmt ") {
      if (end - chunk.body < 16) throw new Error(`the speech of ${model} has a cut fmt chunk`);
      let code = view.getUint16(chunk.body, true);
      if (code === 0xfffe && end - chunk.body >= 26) code = view.getUint16(chunk.body + 24, true);
      format = {
        code,
        channels: view.getUint16(chunk.body + 2, true),
        rate: view.getUint32(chunk.body + 4, true),
        blockAlign: view.getUint16(chunk.body + 12, true),
        bits: view.getUint16(chunk.body + 14, true),
      };
    } else if (chunk.id === "data") {
      if (format == null) throw new Error(`the speech of ${model} has no format before its data`);
      return decodeWav(bytes, chunk.body, end, format, model);
    }
  }
  throw new Error(`the speech of ${model} has no data`);
}

/** The mono samples of the `data` chunk of a WAV file in `format`. */
function decodeWav(
  bytes: Uint8Array,
  body: number,
  end: number,
  format: WavFormat,
  model: string,
): { readonly rate: number; readonly samples: Float32Array } {
  const { code, channels, rate, bits } = format;
  if (channels === 0 || rate === 0) throw new Error(`the speech of ${model} has no channel or no rate`);
  const width = Math.floor(bits / 8);
  const frameBytes = format.blockAlign >= channels * width ? format.blockAlign : channels * width;
  const frames = frameBytes === 0 ? 0 : Math.floor((end - body) / frameBytes);
  const samples = new Float32Array(frames);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel++) {
      const at = body + frame * frameBytes + channel * width;
      let value: number;
      if (code === 1 && bits === 8) {
        value = ((bytes[at] ?? 0) - 128) / 128;
      } else if (code === 1 && bits === 16) {
        value = view.getInt16(at, true) / 32_768;
      } else if (code === 1 && bits === 24) {
        let raw = (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16);
        if ((raw & 0x80_0000) !== 0) raw -= 0x100_0000;
        value = raw / 8_388_608;
      } else if (code === 1 && bits === 32) {
        value = view.getInt32(at, true) / 2_147_483_648;
      } else if (code === 3 && bits === 32) {
        value = view.getFloat32(at, true);
      } else {
        throw new Error(`the speech of ${model} is not 16-bit PCM or 32-bit float`);
      }
      sum += value;
    }
    samples[frame] = sum / channels;
  }
  return { rate, samples };
}

/** `samples` at `from` samples a second, resampled to `to` samples a second. */
function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to || samples.length === 0) return samples;
  const length = Math.max(1, Math.round((samples.length * to) / from));
  const out = new Float32Array(length);
  const step = from / to;
  for (let i = 0; i < length; i++) {
    const at = i * step;
    const left = Math.floor(at);
    const frac = at - left;
    const a = samples[left] ?? 0;
    const b = samples[left + 1] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/** The speech of an answer of the model as a 24 kHz WAV file: the output of a model that gives
 * another sample rate is resampled to the rate of the voices of aula. */
async function speechWav(answer: unknown, model: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = await answerBytes(answer, model);
  const { rate, samples } = wavSamples(bytes, model);
  return samplesWav(resample(samples, rate, RATE), RATE);
}

/** The speech of `text` from the `AI` binding, with the model and speaker of the language of the
 * install, as a 24 kHz WAV file, or the error of the call. */
export async function speak(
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
    return { wav: await speechWav(answer, pick.model) };
  } catch (error) {
    const who = pick == null ? "Cloudflare AI" : `Cloudflare AI (${pick.model})`;
    return { failed: `${who}: ${error instanceof Error ? error.message : String(error)}` };
  }
}
