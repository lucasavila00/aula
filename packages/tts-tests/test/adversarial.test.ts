// Adversarial tests of the narrator engine of the aula component, with random weights (no model
// files, so they run in CI):
// - determinism: the same bytes from fresh and reused instances, in any call order, after longer inputs;
// - bad inputs and bad weight files: a clear error, never a wrong result, a crash or a hang;
// - golden hashes: SHA-256 of the output on fixed inputs (a change of any output byte shows here).
import { expect, test } from "vitest";

import { readHeader, type Kind } from "../src/format.ts";
import { integers, randomWeights, sha256, type WeightOptions } from "../src/fixtures.ts";
import { GOLDEN, load, options, type Call, type Model } from "../src/narrator.ts";
import { refusal } from "./refuses.ts";

const IDS = [1, 20, 31, 44, 52, 60, 3, 18, 2];
const STRESS = IDS.map((_, i) => i % 3);
const KINDS: readonly Kind[] = ["tiny-voca", "student"];
const call = (kind: Kind, extra: Call = {}): Call => ({
  ...(kind === "tiny-voca" ? { stress: STRESS } : {}),
  ...extra,
});
const bytes = (kind: Kind, o: WeightOptions = {}): Uint8Array => new Uint8Array(randomWeights(kind, o));
/** A model with random weights whose durations are about `frames` frames a token. */
const narrator = (kind: Kind, frames = 4): Model => load(bytes(kind, { durationBias: Math.log1p(frames) }));
const speak = (n: Model, ids: readonly number[], c: Call) => n.speak(Uint32Array.from(ids), options(c));

// --- Determinism ------------------------------------------------------------------------------------

for (const kind of KINDS) {
  test(`${kind}: the same bytes from fresh and reused instances, in any call order`, { timeout: 60_000 }, () => {
    const a = narrator(kind);
    const short = speak(a, IDS, call(kind));
    const next = integers(11);
    const long = Array.from({ length: 160 }, () => 1 + next(60));
    const longCall: Call = kind === "tiny-voca" ? { stress: long.map(() => next(3)) } : {};
    const first = speak(a, long, longCall);
    // The work area is now sized for the long input: the short one must not see its old values.
    const again = speak(a, IDS, call(kind));
    expect(sha256(again.audio)).toBe(sha256(short.audio));
    expect(again.durations).toEqual(short.durations);
    const b = narrator(kind);
    expect(sha256(speak(b, long, longCall).audio)).toBe(sha256(first.audio));
    expect(sha256(speak(b, IDS, call(kind)).audio)).toBe(sha256(short.audio));
    // `durations` alone, then `speak`, give the same durations.
    expect(b.durations(Uint32Array.from(IDS), options(call(kind)))).toEqual(short.durations);
    // The memory does not keep growing on the same input.
    const memory = b.memoryBytes();
    for (let i = 0; i < 3; i++) speak(b, long, longCall);
    expect(b.memoryBytes()).toBe(memory);
  });

  test(`${kind}: given durations give audio of that length`, () => {
    const n = narrator(kind);
    const durations = IDS.map((_, i) => 1 + (i % 5));
    const out = speak(n, IDS, call(kind, { durations }));
    expect(out.audio.length).toBe(durations.reduce((x, y) => x + y, 0) * n.hop());
    expect(Array.from(out.durations)).toEqual(durations);
    expect(out.audio.every(Number.isFinite) && out.audio.some((x) => x !== 0)).toBe(true);
  });

  test(`${kind}: golden hashes of the output`, () => {
    const out = speak(narrator(kind), IDS, call(kind, { seed: 3 }));
    expect({ durations: sha256(out.durations), audio: sha256(out.audio) }).toEqual(GOLDEN[kind]);
  });
}

test("tiny-voca: the noise of a seed is the same on every run; seeds give other noise", () => {
  const n = narrator("tiny-voca");
  const a = sha256(speak(n, IDS, { stress: STRESS, seed: 7 }).audio);
  expect(sha256(speak(n, IDS, { stress: STRESS, seed: 7 }).audio)).toBe(a);
  expect(sha256(speak(n, IDS, { stress: STRESS, seed: 8 }).audio)).not.toBe(a);
});

// --- Bad inputs: a clear error ------------------------------------------------------------------------

test("bad inputs give a clear error", () => {
  const t = narrator("tiny-voca");
  const s = narrator("student");
  expect(() => speak(t, [], { stress: [] })).toThrow(refusal(/no tokens/));
  expect(() => speak(t, [1, 76], { stress: [0, 0] })).toThrow(refusal(/out of range/));
  expect(() => speak(t, [1, 2], { stress: [0, 3] })).toThrow(refusal(/stress/));
  expect(() => speak(t, [1, 2], {})).toThrow(refusal(/stress/));
  expect(() => speak(t, [1, 2, 3], { stress: [0] })).toThrow(refusal(/stress/));
  expect(() => speak(t, [1, 2], { stress: [0, 0], voice: 2 })).toThrow(refusal(/voice/));
  expect(() => speak(s, [1, 178], {})).toThrow(refusal(/out of range/));
  for (const speed of [Number.NaN, 0, -1, 0.2, 4.5, Infinity])
    expect(() => speak(t, [1, 2], { stress: [0, 0], speed })).toThrow(refusal(/speed/));
  expect(() => speak(t, [1, 2], { stress: [0, 0], durations: [1] })).toThrow(refusal(/duration/));
  expect(() => speak(t, [1, 2], { stress: [0, 0], durations: [0, 0] })).toThrow(refusal(/no frames/));
  expect(() => speak(t, [1, 2], { stress: [0, 0], durations: [2, 2], noise: new Float32Array(3) })).toThrow(
    refusal(/noise/),
  );
  expect(() => speak(t, [1, 2], { stress: [0, 0], pitchShift: Number.NaN, durations: [2, 2] })).toThrow(
    refusal(/pitch/),
  );
  expect(() => speak(t, [1, 2], { stress: [0, 0], pitchRange: Infinity, durations: [2, 2] })).toThrow(refusal(/pitch/));
  // 2^23 frames of 256 samples overflow a 32-bit sample count.
  for (const durations of [
    [2 ** 23, 1],
    [1e9, 1],
    [2 ** 32 - 1, 2 ** 32 - 1],
  ]) {
    expect(() => speak(t, [1, 2], { stress: [0, 0], durations })).toThrow(refusal(/frames/));
  }
});

test("the engine gives the same bytes after a failed call", () => {
  const n = narrator("tiny-voca");
  const before = sha256(speak(n, IDS, { stress: STRESS }).audio);
  expect(() => speak(n, [1, 2], { stress: [0, 0], durations: [2 ** 23, 1] })).toThrow(refusal(/frames/));
  expect(sha256(speak(n, IDS, { stress: STRESS }).audio)).toBe(before);
});

test("tiny-voca: a token that is not a phone has one duration (its presence logit decides)", () => {
  // The random weights mark the odd ids as phones (phone_tokens[j] = j % 2): 14 is not a phone.
  expect(narrator("tiny-voca").durations(Uint32Array.of(14), options({ stress: [0] }))).toHaveLength(1);
});

test("the output is finite at the speed limits and with extreme pitch settings", () => {
  for (const kind of KINDS) {
    const n = narrator(kind);
    for (const extra of [
      { speed: 0.25 },
      { speed: 4 },
      { speed: 0.9 },
      { speed: 1.0000001 },
      { pitchShift: 30 },
      { pitchShift: -30 },
      { pitchRange: 0 },
      { pitchRange: 1e6 },
    ]) {
      expect(speak(n, IDS, call(kind, extra)).audio.every(Number.isFinite)).toBe(true);
    }
  }
});

// --- Bad weight files: a clear error ------------------------------------------------------------------

test("weight files that are truncated, padded or not weight files fail with a clear error", () => {
  const good = bytes("student");
  const { data } = readHeader(randomWeights("student"));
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
    expect(() => load(good.slice(0, cut))).toThrow(refusal(/weight file|header|size|truncated|short/i));
  }
  const longer = new Uint8Array(good.length + 16);
  longer.set(good);
  expect(() => load(longer)).toThrow(refusal(/size|after/));
  const wrongMagic = good.slice();
  wrongMagic[0] = 0x42;
  expect(() => load(wrongMagic)).toThrow(refusal(/not an engine weight file/));
  const badLength = good.slice();
  new DataView(badLength.buffer).setUint32(4, 0xffffffff, true);
  expect(() => load(badLength)).toThrow(refusal(/weight file|header/i));
  const nan = bytes("student", { poke: { name: "model.voices.weight", index: 3, value: Number.NaN } });
  expect(() => load(nan)).toThrow(refusal(/finite/));
});

/** A tiny-voca file made with `o`. */
const tiny = (o: WeightOptions) => (): Model => load(bytes("tiny-voca", o));

test("a header whose shapes or config do not match the model fails with a clear error", () => {
  // A vocabulary in the config larger than the token table: ids past the table would read other weights.
  expect(tiny({ config: { vocab: 500, voices: 2, channels: 192 } })).toThrow(refusal(/vocab|shape/));
  expect(tiny({ config: { vocab: 76, voices: 9, channels: 192 } })).toThrow(refusal(/voice|shape/));
  const qkv = "model.encoder.blocks.0.attention.qkv.weight";
  expect(tiny({ shapes: (name, shape) => (name === qkv ? [192, 192] : shape) })).toThrow(refusal(/shape/));
  expect(tiny({ config: { vocab: 76, voices: 2, channels: 256 } })).toThrow(refusal(/channels|shape/));
});
