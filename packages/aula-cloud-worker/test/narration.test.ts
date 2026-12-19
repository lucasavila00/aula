// The voice `cloud/voice` (src/narration.ts): the table of the model and the speaker of each
// language, the input shape that each model gets, and its speech as a 24 kHz WAV file. The
// end-to-end call of the Worker is packages/web-tests/tests/cloud.spec.ts.
/// <reference types="node" />

import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { VOICE_TABLE, cueVoice, type NarrationEnv, speak } from "../src/narration.ts";

/** One call of the fake `AI` binding. */
interface Call {
  readonly model: string;
  readonly input: Readonly<Record<string, string>>;
  readonly options: { readonly returnRawResponse?: boolean | null | undefined } | null | undefined;
}

/** An environment of `language` with a fake `AI` binding that answers `answer` and records each
 * call. */
function fakeEnv(language: string, answer: (call: Call) => unknown): { env: NarrationEnv; calls: Call[] } {
  const calls: Call[] = [];
  const env: NarrationEnv = {
    AULA_LANGUAGE: language,
    AI: {
      run(model, input, options) {
        const call = { model, input, options };
        calls.push(call);
        return answer(call);
      },
    },
  };
  return { env, calls };
}

/** A mono WAV file of `samples` 16-bit PCM at `rate`. */
function wav(samples: readonly number[], rate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(out.buffer);
  const ascii = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, samples[i] ?? 0, true);
  return out;
}

/** The rate of a WAV file. */
const rateOf = (bytes: Uint8Array): number =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(24, true);

/** A WAV file as the audio of an answer of a model that returns a data URL. */
function dataUrl(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

test("one table picks the model and the speaker of each language, and both are in the cue key", () => {
  expect(VOICE_TABLE).toEqual({
    en: { model: "@cf/deepgram/aura-2-en", speaker: "pandora" },
    es: { model: "@cf/deepgram/aura-2-es", speaker: "aquila" },
    "pt-BR": { model: "google/gemini-3.8-flash-tts", speaker: "Kore" },
  });
  expect(cueVoice({ AULA_LANGUAGE: "en" })).toBe("cloud/voice:@cf/deepgram/aura-2-en:pandora");
  expect(cueVoice({ AULA_LANGUAGE: "es" })).toBe("cloud/voice:@cf/deepgram/aura-2-es:aquila");
  expect(cueVoice({ AULA_LANGUAGE: "pt-BR" })).toBe("cloud/voice:google/gemini-3.8-flash-tts:Kore");
  expect(() => cueVoice({ AULA_LANGUAGE: "fr" })).toThrow('the language "fr" has no voice of cloud/voice');
});

test("an en speech calls aura-2-en with pandora, and a 48 kHz WAV comes back at 24 kHz", async () => {
  const samples = Array.from({ length: 1000 }, (_, i) => Math.round(8000 * Math.sin(i / 10)));
  const source = wav(samples, 48_000);
  const { env, calls } = fakeEnv("en", () => new Response(source, { headers: { "Content-Type": "audio/wav" } }));
  const spoken = await speak(env, "Hello.");
  if (!("wav" in spoken)) throw new Error(spoken.failed);
  expect(calls).toEqual([
    {
      model: "@cf/deepgram/aura-2-en",
      input: { text: "Hello.", speaker: "pandora", encoding: "linear16", container: "wav" },
      options: { returnRawResponse: true },
    },
  ]);
  expect(rateOf(spoken.wav)).toBe(24_000);
  expect((spoken.wav.length - 44) / 2).toBe(500);
});

test("an es speech calls aura-2-es with aquila and reads a data URL answer", async () => {
  const source = wav([0, 1000, -1000, 0], 24_000);
  const { env, calls } = fakeEnv("es", () => ({ audio: dataUrl(source) }));
  const spoken = await speak(env, "Hola.");
  if (!("wav" in spoken)) throw new Error(spoken.failed);
  expect(calls).toEqual([
    {
      model: "@cf/deepgram/aura-2-es",
      input: { text: "Hola.", speaker: "aquila", encoding: "linear16", container: "wav" },
      options: { returnRawResponse: true },
    },
  ]);
  expect(rateOf(spoken.wav)).toBe(24_000);
  expect(spoken.wav.length).toBe(44 + 4 * 2);
});

test("the fixture language-pt-br calls the pt-BR model with Kore as its voice", async () => {
  const fixture: unknown = JSON.parse(
    readFileSync(new URL("../../../fixtures/language-pt-br/aula.json", import.meta.url).pathname, "utf8"),
  );
  const language = String(Reflect.get(Object(fixture), "language"));
  expect(language).toBe("pt-BR");
  const source = wav([0, 500, -500, 0], 24_000);
  const { env, calls } = fakeEnv(language, () => ({ audio: dataUrl(source) }));
  const spoken = await speak(env, "Um vídeo em português brasileiro.");
  if (!("wav" in spoken)) throw new Error(spoken.failed);
  expect(calls).toEqual([
    {
      model: "google/gemini-3.8-flash-tts",
      input: { text: "Um vídeo em português brasileiro.", voice: "Kore" },
      options: undefined,
    },
  ]);
  expect(rateOf(spoken.wav)).toBe(24_000);
});

test("a failed call names the model of the language", async () => {
  const { env } = fakeEnv("en", () => {
    throw new Error("the model is down");
  });
  const spoken = await speak(env, "Hello.");
  expect(spoken).toEqual({
    failed: "Cloudflare AI (@cf/deepgram/aura-2-en): the model is down",
  });
});
