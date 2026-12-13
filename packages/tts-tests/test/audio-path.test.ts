// The narration on aula's audio path, from the raw model output to the mixer: nothing but the
// expected changes. For one cue (one model call), against ONNX Runtime Web on the release's ONNX
// export:
// - (a) ONNX → (b) the engine's `tts`: the same gain, a residual far under the speech, and no
//   band of the residual that stands out (a filter, a resample or a ring would make one);
// - (b) → (c) the paced speech (`speakAulaVoice`): the same samples, cut with the fixed margins,
//   and only the outer 10 ms of each margin fade;
// - (c) → (d) the mixer with no music: each sample times the gain of the mix (`GAIN_DB`, -2 dB),
//   with nothing else.
// The limits come from the measured values (#1109): 69.3 dB SNR, -64.6 dB peak and -74 dB in the
// loudest 1 kHz band of the residual, each with a margin.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import { music } from "@beff/aula-core/run";
import { batchesOf, britishPhonemizer, KOKORO_VOCAB, MAX_TOKENS, speakAulaVoice, tokenize } from "@beff/aula-narration";
import { aulaVoiceWeightFile, cachedAsset, type FsCapability } from "@beff/aula-narration/node";
import * as ort from "onnxruntime-web";
import { expect, test } from "vitest";

import { ASSETS, AULA_VOICE_ONNX, noDownload } from "../../dev-scripts/assets.ts";
import { load, options } from "../src/narrator.ts";
import { fit } from "../src/residual.ts";

const TEXT = "Every run of the model gives the same sound, with no noise and no sampling.";
const RATE = 24_000;
/** The samples of the fade at the outer end of each margin: 10 ms. */
const FADE = RATE / 100;

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

/** The place of `inner` in `whole`: the lag where they are the same samples, or -1. */
function placeOf(inner: Float32Array, whole: Float32Array): number {
  for (let lag = 0; lag + inner.length <= whole.length; lag++) {
    let same = true;
    for (let i = 0; i < inner.length && same; i++) same = inner[i] === whole[lag + i];
    if (same) return lag;
  }
  return -1;
}

test(
  "the narration goes from the model to the mixer with only the cut, the fades and the gain",
  { timeout: 120_000 },
  async () => {
    const avw = await aulaVoiceWeightFile(
      capabilities,
      {
        fetch: noDownload,
        sleep: () => Promise.resolve(),
        cache: ASSETS,
        downloadTried: () => undefined,
        downloading: () => undefined,
      },
      "en",
    );
    const model = load(avw);
    const phonemize = britishPhonemizer(new Set(KOKORO_VOCAB.keys()), {});
    const batches = await batchesOf(phonemize, TEXT, MAX_TOKENS);
    expect(batches).toHaveLength(1);
    const ids = [0, ...tokenize(KOKORO_VOCAB, batches[0] ?? "").ids, 0];

    // (a) The reference: ONNX Runtime Web.
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(
      new Uint8Array(await fs.readFile(cachedAsset(ASSETS, AULA_VOICE_ONNX))),
      {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      },
    );
    const result = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
      voice: new ort.Tensor("int64", BigInt64Array.of(0n), [1]),
      speed: new ort.Tensor("float32", Float32Array.of(1), [1]),
    });
    await session.release();
    const a = result["audio"]?.data;
    if (!(a instanceof Float32Array)) throw new Error("the graph has no audio");

    // (b) The engine.
    const b = Float32Array.from(model.speak(Uint32Array.from(ids), options({})).audio);
    expect(b.length).toBe(a.length);
    const ab = fit(b, a, RATE, { search: 32 });
    expect(ab.offset).toBe(0);
    expect(Math.abs(20 * Math.log10(ab.gain))).toBeLessThan(0.001);
    expect(ab.snr).toBeGreaterThan(60);
    expect(ab.peak).toBeLessThan(-55);
    expect(Math.max(...ab.bands)).toBeLessThan(-65);

    // (c) The paced speech: (b) from its place, with the fades at the outer 10 ms only.
    const laid = await speakAulaVoice(
      {
        model: {
          speak: (call, voice) => model.speak(Uint32Array.from(call), { voice }),
          durations: (call, voice) => model.durations(Uint32Array.from(call), { voice }),
        },
        phonemize,
        language: "en",
      },
      TEXT.split(" "),
      { sentences: [0], sentencePause: 0.5 },
    );
    if (laid._tag === "Left") throw new Error("no speech");
    const speech = laid.right;
    const c = speech.samples;
    expect(speech.sampleRate).toBe(RATE);
    const at = placeOf(c.subarray(FADE, c.length - FADE), b) - FADE;
    expect(at).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < FADE; i++) {
      expect(c[i]).toBe(Math.fround((b[at + i] ?? 0) * (i / FADE)));
      expect(c[c.length - 1 - i]).toBe(Math.fround((b[at + c.length - 1 - i] ?? 0) * (i / FADE)));
    }

    // (d) The mixer, with no music: each sample of the speech times the gain of the mix.
    const start = RATE / 5;
    const mixer = music.ChapterMix.silent(start + c.length + start, RATE);
    const d = new Float32Array(mixer.mix([{ at: start, samples: c }], 1));
    mixer[Symbol.dispose]();
    const gain = Math.fround(10 ** (-2 / 20));
    const want = new Float32Array(d.length);
    for (const [i, value] of c.entries()) want[start + i] = Math.fround(value * gain);
    // The same values (0 and -0 are the same value: the mixer adds the speech to a silence of +0).
    expect(d.length).toBe(want.length);
    expect([...d.keys()].filter((i) => d[i] !== want[i])).toEqual([]);
  },
);
