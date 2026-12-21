// The voice of aula-cloud (src/narration.ts): the table of the voice id, the model and the speaker of each
// language, the input shape that each model gets, and its speech as the WAV file of the model. The
// end-to-end call of the Worker is packages/web-tests/tests/cloud.spec.ts.
/// <reference types="node" />

import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { voices, speak, invalidPick, preparedVoices } from "../src/narration.ts";
import { bindingsOf, NO_NETWORK } from "./capabilities.ts";

/** One call of the fake `AI` binding. */
interface Call {
  readonly model: string;
  readonly input: Readonly<Record<string, string>>;
  readonly options: { readonly returnRawResponse?: boolean | null | undefined } | null | undefined;
}

/** An environment of `language` with a fake `AI` binding that answers `answer` and records each
 * call. */
function fakeEnv(language: string, answer: (call: Call) => unknown, enabled?: string | null | undefined) {
  const calls: Call[] = [];
  const capabilities = {
    ...NO_NETWORK,
    ...bindingsOf({
      AULA_LANGUAGE: language,
      CLOUD_VOICES: enabled,
      AI: {
        run(model, input, options) {
          const call = { model, input, options };
          calls.push(call);
          return answer(call);
        },
      },
    }),
  };
  return { capabilities, calls };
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

/** Bytes of `type` as the audio of an answer of a model that returns a data URL. */
function dataUrl(bytes: Uint8Array, type: string): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${type};base64,${btoa(binary)}`;
}

test("the install offers local and host voices of its language, including Kore", async () => {
  for (const [language, local] of [
    ["en", "aula/emma"],
    ["es", "aula/dora-es"],
    ["pt-BR", "aula/dora-pt"],
  ] as const) {
    const offered = (await voices(fakeEnv(language, () => null).capabilities.bindings)).map(({ id }) => id);
    expect(offered).toContain(local);
    expect(offered).toContain("cloud-gemini/kore");
    expect(offered.includes("cloud-aura2/pandora")).toBe(language === "en");
    expect(offered.includes("cloud-aura2/aquila")).toBe(language === "es");
  }
});

test("an en speech calls aura-2-en with pandora, and its WAV comes back as the model gives it", async () => {
  const samples = Array.from({ length: 1000 }, (_, i) => Math.round(8000 * Math.sin(i / 10)));
  const source = wav(samples, 48_000);
  const { capabilities, calls } = fakeEnv(
    "en",
    () => new Response(source, { headers: { "Content-Type": "audio/wav" } }),
  );
  const spoken = await speak(capabilities, "cloud-aura2/pandora", "Hello.");
  if (!("wav" in spoken)) throw new Error(spoken.failed);
  expect(calls).toEqual([
    {
      model: "@cf/deepgram/aura-2-en",
      input: { text: "Hello.", speaker: "pandora", encoding: "linear16", container: "wav" },
      options: { returnRawResponse: true },
    },
  ]);
  expect(spoken.wav).toEqual(source);
});

test("an es speech calls aura-2-es with aquila and reads a data URL answer", async () => {
  const source = wav([0, 1000, -1000, 0], 24_000);
  const { capabilities, calls } = fakeEnv("es", () => ({ audio: dataUrl(source, "audio/wav") }));
  const spoken = await speak(capabilities, "cloud-aura2/aquila", "Hola.");
  if (!("wav" in spoken)) throw new Error(spoken.failed);
  expect(calls).toEqual([
    {
      model: "@cf/deepgram/aura-2-es",
      input: { text: "Hola.", speaker: "aquila", encoding: "linear16", container: "wav" },
      options: { returnRawResponse: true },
    },
  ]);
  expect(spoken.wav).toEqual(source);
});

test("the fixture language-pt-br calls the pt-BR model with Kore, and its raw 16-bit PCM becomes a WAV", async () => {
  const fixture: unknown = JSON.parse(
    readFileSync(new URL("../../../fixtures/language-pt-br/aula.json", import.meta.url).pathname, "utf8"),
  );
  const language = String(Reflect.get(Object(fixture), "language"));
  expect(language).toBe("pt-BR");
  const source = wav([0, 500, -500, 0], 24_000);
  const pcm = source.slice(44);
  const { capabilities, calls } = fakeEnv(language, () => ({ audio: dataUrl(pcm, "audio/L16;codec=pcm;rate=24000") }));
  const spoken = await speak(capabilities, "cloud-gemini/kore", "Um vídeo em português brasileiro.");
  if (!("wav" in spoken)) throw new Error(spoken.failed);
  expect(calls).toEqual([
    {
      model: "google/gemini-3.8-flash-tts",
      input: { text: "Um vídeo em português brasileiro.", voice: "Kore" },
      options: undefined,
    },
  ]);
  expect(spoken.wav).toEqual(source);
});

test("a failed call names the model of the language", async () => {
  const { capabilities } = fakeEnv("en", () => {
    throw new Error("the model is down");
  });
  const spoken = await speak(capabilities, "cloud-aura2/pandora", "Hello.");
  expect(spoken).toEqual({
    failed: "Cloudflare AI (@cf/deepgram/aura-2-en): the model is down",
  });
});

test("two English installs can offer different cloud voices without changing saved audio", async () => {
  const pandora = "cloud-aura2/pandora";
  const kore = "cloud-gemini/kore";
  const first = fakeEnv("en", () => null, pandora);
  const second = fakeEnv("en", () => null, kore);
  const offered = await voices(first.capabilities.bindings);
  expect(offered.filter((row) => row.provider === "cloudflare").map((row) => row.id)).toEqual([pandora]);
  expect(offered).toContainEqual(expect.objectContaining({ id: "aula/emma", provider: "local" }));
  expect(
    (await voices(second.capabilities.bindings)).filter((row) => row.provider === "cloudflare").map((row) => row.id),
  ).toEqual([kore]);
  expect(
    (await voices(bindingsOf({ AULA_LANGUAGE: "en" }).bindings)).some((row) => row.provider === "cloudflare"),
  ).toBe(false);
  expect(await speak(second.capabilities, pandora, "Hello")).toMatchObject({
    failed: expect.stringContaining(pandora),
  });
  expect(second.calls).toEqual([]);
  const picks = { intro: { narrator: pandora, preNarrators: [pandora] } };
  const saved = preparedVoices(picks, offered);
  expect(saved).toEqual([{ id: pandora, name: "Pandora", description: "English · Aura 2" }]);
});

test("a cloud video requires a prepared cloud initial voice, and no build prepares a local voice", async () => {
  const cloud = "cloud-aura2/pandora";
  const local = "aula/emma";
  const offered = await voices(fakeEnv("en", () => null, cloud).capabilities.bindings);
  const both = [cloud, local];
  const pick = { narrator: local, preNarrators: both };
  expect(invalidPick("intro", pick, "cloud", offered)).toContain("cloud voice");
  expect(invalidPick("intro", pick, "any", offered)).toContain("pre-narrates the local voice aula/emma");
  expect(invalidPick("intro", { narrator: cloud, preNarrators: [local] }, "cloud", offered)).toContain(
    "include the initial",
  );
  expect(invalidPick("intro", { narrator: cloud, preNarrators: both }, "cloud", offered)).toBe(
    "the video intro pre-narrates the local voice aula/emma: a local voice narrates live in the full player. Remove it from preNarrators.",
  );
  expect(invalidPick("intro", { narrator: cloud, preNarrators: [cloud] }, "cloud", offered)).toBeNull();
  expect(
    invalidPick("intro", { narrator: cloud, preNarrators: [cloud, "cloud-gemini/kore"] }, "cloud", offered),
  ).toContain("cloud-gemini/kore");
});
