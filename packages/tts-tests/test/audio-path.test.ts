// The narration on aula's audio path, from the raw model output to the mixer: nothing but the
// expected changes. For one cue (one model call), against ONNX Runtime Web on the release's ONNX
// export:
// - (a) ONNX → (b) the engine's `tts` on the float32 weight file of the release (the ONNX export
//   has the same weights): the same gain, a residual far under the speech, and no band of the
//   residual that stands out (a filter, a resample or a ring would make one);
// - (b) the hosted (quantized) weight file → (c) the paced speech (`speakCue`): the same samples, cut with the fixed margins,
//   and only the outer 10 ms of each margin fade;
// - (c) → (d) the mixer with no music: each sample times the gain of the mix (`GAIN_DB`, -2 dB),
//   with nothing else.
// The limits come from the measured values (#1109): 69.3 dB SNR, -64.6 dB peak and -74 dB in the
// loudest 1 kHz band of the residual, each with a margin.

import { AULA_VOICE_FILES, AULA_VOICE_RELEASE, speakCue } from "aula-voice";
import { hostedFiles } from "aula-voice/node";
import * as ort from "onnxruntime-web";
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { ASSETS, sharedStorage, voiceBag } from "../../dev-scripts/assets.ts";
import { AULA_VOICE_ONNX, releaseFile } from "../src/release-files.ts";
import { load, options } from "../src/narrator.ts";
import { fit } from "../src/residual.ts";
import { nodeEngine } from "@beff/aula/node";
import { catalogLanguage, catalogVoice, getEngine, getCatalogMemoized } from "aula-engine";

/** The root bag of the tests. */
const tested = await nodeEngine();

const TEXT = "Every run of the model gives the same sound, with no noise and no sampling.";
const RATE = 24_000;
/** The samples of the fade at the outer end of each margin: 10 ms. */
const FADE = RATE / 100;

/** The bag of the tests: the hosted files in the asset cache, as the CLI gets them. The values
 * of the run live as long as the test file. */
const capabilities = voiceBag(sharedStorage);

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
    await using _run = await videoRun(await nodeEngine());
    const [rawModel, rawConfig] = await hostedFiles(capabilities, ASSETS, [
      releaseFile(tested, AULA_VOICE_FILES.model, AULA_VOICE_RELEASE),
      releaseFile(tested, AULA_VOICE_FILES.config, AULA_VOICE_RELEASE),
    ]);
    if (!rawModel || !rawConfig) throw new Error("no raw release files");
    const float32 = load(tested, getEngine(tested).tts.weightFile(rawModel, rawConfig));
    const catalog = await getCatalogMemoized(tested);
    const english = catalogVoice(catalog, catalogLanguage(catalog, "en").defaultVoice).files[0];
    if (english == null) throw new Error("the English aula voice has no weight file");
    const weights = await capabilities.assets.hosted(english);
    if (weights._tag === "Left") throw new Error(weights.left);
    const model = load(tested, weights.right);
    const batches = getEngine(tested).tts.tokenBatches(TEXT, "en", []);
    expect(batches).toHaveLength(1);
    const ids = [0, ...(batches[0]?.ids ?? []), 0];

    // (a) The reference: ONNX Runtime Web.
    ort.env.wasm.numThreads = 1;
    const [onnx] = await hostedFiles(capabilities, ASSETS, [releaseFile(tested, AULA_VOICE_ONNX, AULA_VOICE_RELEASE)]);
    if (!onnx) throw new Error("no ONNX export");
    const session = await ort.InferenceSession.create(onnx, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    const result = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
      voice: new ort.Tensor("int64", BigInt64Array.of(0n), [1]),
      speed: new ort.Tensor("float32", Float32Array.of(1), [1]),
    });
    await session.release();
    const a = result["audio"]?.data;
    if (!(a instanceof Float32Array)) throw new Error("the graph has no audio");

    // (b) The engine, on the float32 file.
    const exact = Float32Array.from(float32.speak(Uint32Array.from(ids), options({})).audio);
    expect(exact.length).toBe(a.length);
    const ab = fit(exact, a, RATE, { search: 32 });
    expect(ab.offset).toBe(0);
    expect(Math.abs(20 * Math.log10(ab.gain))).toBeLessThan(0.001);
    expect(ab.snr).toBeGreaterThan(60);
    expect(ab.peak).toBeLessThan(-55);
    expect(Math.max(...ab.bands)).toBeLessThan(-65);

    // (c) The paced speech of the hosted file: its model output from its place, with the fades
    // at the outer 10 ms only.
    const b = Float32Array.from(model.speak(Uint32Array.from(ids), options({})).audio);
    const laid = speakCue(model, RATE, "en", TEXT.split(" "), { sentences: [0], sentencePause: 0.5 });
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
    const end = start + c.length;
    const cue = { text: TEXT, startFrame: start, speechStartFrame: start, endFrame: end, words: [], sentences: [] };
    const mixer = getEngine(tested).music.ChapterMix.silent(
      {
        sampleRate: RATE,
        samples: end + start,
        frames: 0,
        narration: { sampleRate: RATE, endFrame: end + start, cues: [cue] },
        cues: [{ at: start, samples: c.length, pieces: [{ from: 0, at: start, samples: c.length }] }],
        clips: [],
        moves: new Uint32Array(),
        width: 854,
        height: 480,
        cardFrame: 0,
        stills: [],
        paragraphs: [],
      },
      RATE,
    );
    const d = new Float32Array(mixer.mix([c], 1));
    mixer[Symbol.dispose]();
    const gain = Math.fround(10 ** (-2 / 20));
    const want = new Float32Array(d.length);
    for (const [i, value] of c.entries()) want[start + i] = Math.fround(value * gain);
    // The same values (0 and -0 are the same value: the mixer adds the speech to a silence of +0).
    expect(d.length).toBe(want.length);
    expect([...d.keys()].filter((i) => d[i] !== want[i])).toEqual([]);
  },
);
