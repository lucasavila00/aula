// Adversarial tests of the narrator engine of the aula component, with random weights (no model
// files, so they run in CI):
// - determinism: the same bytes from fresh and reused instances, in any call order, after longer inputs;
// - bad inputs and bad weight files: a clear error, never a wrong result, a crash or a hang;
// - golden hashes: SHA-256 of the output on fixed inputs (a change of any output byte shows here).
import { videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import { readHeader } from "../src/format.ts";
import { integers, randomWeights, sha256, STUDENT_CONFIG, type WeightOptions } from "../src/fixtures.ts";
import { GOLDEN, GOLDEN_FLOW, load, options, type Call, type Model } from "../src/narrator.ts";
import { refusal } from "./refuses.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const IDS = [1, 20, 31, 44, 52, 60, 3, 18, 2];
const bytes = (o: WeightOptions): Uint8Array => new Uint8Array(randomWeights(o));
/** A model with random weights whose durations are about `frames` frames a token. */
const narrator = (frames: number): Model => load(tested, bytes({ durationBias: Math.log1p(frames) }));
const speak = (n: Model, ids: readonly number[], c: Call) => n.speak(Uint32Array.from(ids), options(c));

// --- Determinism ------------------------------------------------------------------------------------

test("the same bytes from fresh and reused instances, in any call order", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  const a = narrator(4);
  const short = speak(a, IDS, {});
  const next = integers(11);
  const long = Array.from({ length: 160 }, () => 1 + next(60));
  const first = speak(a, long, {});
  // The work area is now sized for the long input: the short one must not see its old values.
  const again = speak(a, IDS, {});
  expect(sha256(again.audio)).toBe(sha256(short.audio));
  expect(again.durations).toEqual(short.durations);
  const b = narrator(4);
  expect(sha256(speak(b, long, {}).audio)).toBe(sha256(first.audio));
  expect(sha256(speak(b, IDS, {}).audio)).toBe(sha256(short.audio));
  // `durations` alone, then `speak`, give the same durations.
  expect(b.durations(Uint32Array.from(IDS), options({}))).toEqual(short.durations);
  // The memory does not keep growing on the same input.
  const memory = b.memoryBytes();
  for (let i = 0; i < 3; i++) speak(b, long, {});
  expect(b.memoryBytes()).toBe(memory);
});

test("given durations give audio of that length", async () => {
  await using _run = await videoRun(await pageEngine());
  const n = narrator(4);
  const durations = IDS.map((_, i) => 1 + (i % 5));
  const out = speak(n, IDS, { durations });
  expect(out.audio.length).toBe(durations.reduce((x, y) => x + y, 0) * n.hop());
  expect(Array.from(out.durations)).toEqual(durations);
  expect(out.audio.every(Number.isFinite) && out.audio.some((x) => x !== 0)).toBe(true);
});

test("golden hashes of the output", async () => {
  await using _run = await videoRun(await pageEngine());
  const out = speak(narrator(4), IDS, {});
  expect({ durations: sha256(out.durations), audio: sha256(out.audio) }).toEqual(GOLDEN);
  for (const [settings, golden] of GOLDEN_FLOW) {
    const studentConfig = { ...STUDENT_CONFIG, ...settings };
    const samples = load(tested, bytes({ durationBias: Math.log1p(4), studentConfig }));
    expect(sha256(speak(samples, IDS, {}).audio)).toBe(golden);
  }
});

// --- Bad inputs: a clear error ------------------------------------------------------------------------

test("bad inputs give a clear error", async () => {
  await using _run = await videoRun(await pageEngine());
  const s = narrator(4);
  expect(() => speak(s, [], {})).toThrow(refusal(/no tokens/));
  expect(() => speak(s, [1, 178], {})).toThrow(refusal(/out of range/));
  expect(() => speak(s, [1, 2], { voice: 2 })).toThrow(refusal(/voice/));
  expect(() => speak(s, [1, 2], { durations: [1] })).toThrow(refusal(/duration/));
  expect(() => speak(s, [1, 2], { durations: [0, 0] })).toThrow(refusal(/no frames/));
  // 2^23 frames overflow a 32-bit sample count.
  for (const durations of [
    [2 ** 23, 1],
    [1e9, 1],
    [2 ** 32 - 1, 2 ** 32 - 1],
  ]) {
    expect(() => speak(s, [1, 2], { durations })).toThrow(refusal(/frames/));
  }
});

test("the engine gives the same bytes after a failed call", async () => {
  await using _run = await videoRun(await pageEngine());
  const n = narrator(4);
  const before = sha256(speak(n, IDS, {}).audio);
  expect(() => speak(n, [1, 2], { durations: [2 ** 23, 1] })).toThrow(refusal(/frames/));
  expect(sha256(speak(n, IDS, {}).audio)).toBe(before);
});

// --- Bad weight files: a clear error ------------------------------------------------------------------

test("weight files that are truncated, padded or not weight files fail with a clear error", async () => {
  await using _run = await videoRun(await pageEngine());
  const good = bytes({});
  const { data } = readHeader(randomWeights({}));
  for (const cut of [
    0,
    3,
    4,
    7,
    8,
    20,
    data - 1,
    data,
    data + 4,
    data + 1000,
    good.length / 2,
    good.length - 16,
    good.length - 1,
  ]) {
    expect(() => load(tested, good.slice(0, cut))).toThrow(refusal(/weight file|header|size|truncated|short/i));
  }
  const longer = new Uint8Array(good.length + 16);
  longer.set(good);
  expect(() => load(tested, longer)).toThrow(refusal(/size|after/));
  const wrongMagic = good.slice();
  wrongMagic[0] = 0x42;
  expect(() => load(tested, wrongMagic)).toThrow(refusal(/not an engine weight file/));
  const badLength = good.slice();
  new DataView(badLength.buffer).setUint32(4, 0xffffffff, true);
  expect(() => load(tested, badLength)).toThrow(refusal(/weight file|header/i));
  const nan = bytes({ poke: { name: "model.voices.weight", index: 3, value: Number.NaN } });
  expect(() => load(tested, nan)).toThrow(refusal(/finite/));
});

/** A weight file made with `o`. */
const file = (o: WeightOptions) => (): Model => load(tested, bytes(o));

test("a header whose shapes or config do not match the model fails with a clear error", async () => {
  await using _run = await videoRun(await pageEngine());
  // A vocabulary in the config larger than the token table: ids past the table would read other weights.
  expect(file({ config: { vocab: 500, voices: 2, channels: 192, head_blocks: 8 } })).toThrow(refusal(/vocab|shape/));
  expect(file({ config: { vocab: 178, voices: 9, channels: 192, head_blocks: 8 } })).toThrow(refusal(/voice|shape/));
  const qkv = "model.encoder.blocks.0.attention.qkv.weight";
  expect(file({ shapes: (name, shape) => (name === qkv ? [192, 192] : shape) })).toThrow(refusal(/shape/));
  expect(file({ config: { vocab: 178, voices: 2, channels: 256, head_blocks: 8 } })).toThrow(refusal(/channels|shape/));
  expect(file({ config: { vocab: 178, voices: 2, channels: 192, head_blocks: 9 } })).toThrow(
    refusal(/tensors|shape|head_blocks/),
  );
});

test("a model whose config.json settings differ from the engine's constants fails with a clear error", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(file({ studentConfig: { ...STUDENT_CONFIG, harmonic_limit: 0.2083 } })).toThrow(
    refusal(/^the model's config\.json has harmonic_limit 0\.2083; the engine has 0\.1042$/),
  );
  const { source_phase: _, ...missing } = STUDENT_CONFIG;
  expect(file({ studentConfig: missing })).toThrow(
    refusal(/^the model's config\.json has no source_phase; the engine has "seeded"$/),
  );
  expect(file({ studentConfig: { ...STUDENT_CONFIG, new_setting: 1 } })).toThrow(
    refusal(/^the model's config\.json has new_setting 1, a setting that the engine does not know$/),
  );
});
