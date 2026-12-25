// The narration on aula's audio path, from the raw model output to the mixer: nothing but the
// expected changes. For one cue (one model call; release.test.ts compares the model with ONNX Runtime):
// - (a) the model output of the hosted (quantized) weight file → (b) the paced speech
//   (`speakSentence`): the same samples, cut with the fixed margins, and only the outer 10 ms of each margin fade. This is the file with no equalizer. With the equalizer of the voice, the
//   speech has the same length and word times. That of George is flat, so the samples are the same too, but for the
//   rounding of its filters;
// - (b) → (c) the mixer with no music: each sample times the gain of the mix (`GAIN_DB`, -2 dB),
//   with nothing else.

import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { sharedStorage, voiceBag, withoutEqualizer } from "../../dev-scripts/assets.ts";
import { difference } from "../src/fixtures.ts";
import { load, options } from "../src/narrator.ts";
import { pageEngine } from "aula-engine/test";
import { catalogLanguage, catalogVoice, getEngine, getCatalogMemoized } from "aula-engine";

/** The root bag of the tests. */
const tested = await pageEngine();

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
    await using _run = await videoRun(await pageEngine());
    const catalog = await getCatalogMemoized(tested);
    const english = catalogVoice(catalog, catalogLanguage(catalog, "en").defaultVoice).files[0];
    if (english == null) throw new Error("the English aula voice has no weight file");
    const weights = await capabilities.assets.hosted(english);
    if (weights._tag === "Left") throw new Error(weights.left);
    const model = load(tested, withoutEqualizer(weights.right));
    const batches = getEngine(tested).tts.tokenBatches(TEXT, "en", []);
    expect(batches).toHaveLength(1);
    const ids = [0, ...(batches[0]?.ids ?? []), 0];

    // The paced speech (b) is the model output (a) from its place, with the fades
    // at the outer 10 ms only.
    const a = Float32Array.from(model.speak(Uint32Array.from(ids), options({})).audio);
    const said = model.speakSentence({ words: TEXT.split(" "), plain: TEXT }, "en");
    if (said.tag === "err") throw new Error("no speech");
    const equalized = load(tested, weights.right).speakSentence({ words: TEXT.split(" "), plain: TEXT }, "en");
    if (equalized.tag === "err") throw new Error("no speech");
    expect(equalized.val.words).toEqual(said.val.words);
    expect(equalized.val.samples.length).toBe(said.val.samples.length);
    expect(difference(equalized.val.samples, said.val.samples).snr).toBeGreaterThan(200);
    const speech = getEngine(tested).tts.joinSpeech([said.val], 0);
    const b = speech.samples;
    expect(speech.sampleRate).toBe(RATE);
    expect(speech.seconds).toBe(b.length / RATE);
    const at = placeOf(b.subarray(FADE, b.length - FADE), a) - FADE;
    expect(at).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < FADE; i++) {
      expect(b[i]).toBe(Math.fround((a[at + i] ?? 0) * (i / FADE)));
      expect(b[b.length - 1 - i]).toBe(Math.fround((a[at + b.length - 1 - i] ?? 0) * (i / FADE)));
    }

    // (c) The mixer, with no music: each sample of the speech times the gain of the mix.
    const start = RATE / 5;
    const end = start + b.length;
    const cue = { text: TEXT, startFrame: start, speechStartFrame: start, endFrame: end, words: [], sentences: [] };
    const mixer = getEngine(tested).music.ChapterMix.silent(
      {
        sampleRate: RATE,
        samples: end + start,
        frames: 0,
        narration: { sampleRate: RATE, endFrame: end + start, cues: [cue] },
        cues: [{ at: start, samples: b.length, pieces: [{ from: 0, at: start, samples: b.length }] }],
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
    const c = new Float32Array(mixer.mix([b], 1));
    mixer[Symbol.dispose]();
    const gain = Math.fround(10 ** (-2 / 20));
    const want = new Float32Array(c.length);
    for (const [i, value] of b.entries()) want[start + i] = Math.fround(value * gain);
    // The same values (0 and -0 are the same value: the mixer adds the speech to a silence of +0).
    expect(c.length).toBe(want.length);
    expect([...c.keys()].filter((i) => c[i] !== want[i])).toEqual([]);
  },
);
