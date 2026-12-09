import { readdirSync } from "node:fs";
import path from "node:path";

import { expect, test } from "../test.ts";
import { EXAMPLES_SITE } from "../sites.ts";

// What the player's sound processor renders in each browser (#1109): the built module of the
// player's audio worklet (aula-app's player-worklet.ts) in an audio context, with the gain node of
// the page. A recorder node takes the output of the gain on the audio thread, so each sample is
// there; nothing is connected to the destination, so no sound goes to a device. The processor gets
// the samples of a mix at 24 kHz and plays them from their start.
// - In a context at 24 kHz, the rate that the player asks for (webaudio.ts), the output is the
//   samples of the mix: no filter, no resample, no change of level.
// - In a context at another rate (a browser that refuses 24 kHz), the band of the mix stays and no
//   image of it comes. The limits are the measured values (#1109) with a margin: the tones within
//   0.0005 dB, the images at -94 dB and lower.

declare global {
  interface Window {
    /** The outputs of the processor, when the click on the test's button has made them. */
    rendered?: Promise<{ liveRate: number; outputs: number[][] }>;
  }
}

/** The path of the built worklet module in the site. */
function workletPath(): string {
  const files = readdirSync(EXAMPLES_SITE, { recursive: true, encoding: "utf8" });
  const found = files.filter((file) => /(^|\/)player-worklet-[\w-]+\.js$/.test(file));
  if (found.length !== 1) throw new Error(`the site has ${String(found.length)} player worklet modules`);
  return `/${(found[0] ?? "").split(path.sep).join("/")}`;
}

/** The mix of the first render: 0.1 s of silence, then 0.4 s of a seeded noise (every frequency
 * of the band). */
function noiseMix(): number[] {
  let seed = 12_345;
  const next = (): number => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 4_294_967_296 - 0.5;
  };
  return Array.from({ length: 12_000 }, (_, i) => (i < 2400 ? 0 : 0.5 * next()));
}

/** The tones of the other renders, and the amplitude of each. */
const TONES = [1000, 11_000];
const AMPLITUDE = 0.25;
/** The mix of the other renders: 0.1 s of silence, then 0.5 s of the tones. */
const toneMix = (): number[] =>
  Array.from({ length: 14_400 }, (_, i) =>
    i < 2400 ? 0 : TONES.reduce((sum, f) => sum + AMPLITUDE * Math.sin((2 * Math.PI * f * i) / 24_000), 0),
  );

/** The level in dB of the tone at `f` Hz in `part` (at `rate`), against `AMPLITUDE`. */
function levelOf(part: number[], rate: number, f: number): number {
  let re = 0;
  let im = 0;
  let sum = 0;
  for (const [i, value] of part.entries()) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / part.length);
    re += value * w * Math.cos((2 * Math.PI * f * i) / rate);
    im += value * w * Math.sin((2 * Math.PI * f * i) / rate);
    sum += w;
  }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / sum / AMPLITUDE);
}

/** The first sample that is not 0. */
const firstSound = (values: readonly number[]): number => values.findIndex((value) => value !== 0);

test("the player's processor plays the mix as it is at 24 kHz, and resamples it with no image at other rates", async ({
  page,
}) => {
  await page.goto("/");
  const module = workletPath();
  const noise = noiseMix();
  const tones = toneMix();
  const renders: [number[], number][] = [
    [noise, 24_000],
    [tones, 48_000],
    [tones, 44_100],
  ];
  // A button whose click (a user gesture: the browser starts an audio context only after one)
  // makes the renders.
  await page.evaluate(
    ({ module: url, renders: list }) => {
      const recorder = `registerProcessor("recorder", class extends AudioWorkletProcessor {
        process(inputs) { this.port.postMessage(Float32Array.from(inputs[0]?.[0] ?? new Float32Array(128))); return true; }
      });`;
      const recorderUrl = URL.createObjectURL(new Blob([recorder], { type: "text/javascript" }));
      /** The output of the processor for `samples` at 24 kHz, in a context at `rate`: from the
       * first sample that is not 0, for the length of the samples and 0.1 s. */
      const run = async (samples: number[], rate: number): Promise<number[]> => {
        const context = new AudioContext({ sampleRate: rate });
        await context.audioWorklet.addModule(url);
        await context.audioWorklet.addModule(recorderUrl);
        const node = new AudioWorkletNode(context, "aula-player", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });
        const record = new AudioWorkletNode(context, "recorder", { numberOfInputs: 1, numberOfOutputs: 0 });
        const gain = context.createGain();
        node.connect(gain);
        gain.connect(record);
        const want = Math.round((samples.length / 24_000 + 0.1) * rate);
        const out: number[] = [];
        const done = new Promise<void>((resolve) => {
          record.port.addEventListener("message", (event: MessageEvent<Float32Array>) => {
            if (out.length === 0 && event.data.every((value) => value === 0)) return;
            out.push(...event.data);
            if (out.length >= want) resolve();
          });
        });
        record.port.start();
        const seconds = samples.length / 24_000;
        const chapters = [{ index: 0, start: 0, from: 0, samples: Float32Array.from(samples) }];
        const audio = { kind: "audio", generation: 1, rate: 24_000, shift: 0, chapters, drop: [], limit: seconds };
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
        node.port.postMessage(audio);
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
        node.port.postMessage({ kind: "play", id: 1, at: 0, limit: seconds });
        await context.resume();
        await done;
        await context.close();
        return out.slice(0, want);
      };
      const button = document.createElement("button");
      button.textContent = "render";
      button.id = "render";
      button.addEventListener("click", () => {
        window.rendered = (async () => {
          const live = new AudioContext({ sampleRate: 24_000 });
          const liveRate = live.sampleRate;
          await live.close();
          const outputs: number[][] = [];
          for (const [samples, rate] of list) outputs.push(await run(samples, rate));
          return { liveRate, outputs };
        })();
      });
      document.body.append(button);
    },
    { module, renders },
  );
  await page.locator("#render").click();
  const { liveRate, outputs } = await page.evaluate(() => {
    if (!window.rendered) throw new Error("the click made no render");
    return window.rendered;
  });
  // The browser gives the rate that the player asks for.
  expect(liveRate).toBe(24_000);
  const [same = [], up = [], odd = []] = outputs;

  // At 24 kHz: from the first sound, each sample is the mix's (as a 32-bit float), to the fall of
  // the gain before the end (the last 10 ms).
  const from = firstSound(noise);
  const end = noise.length - 240;
  const start = firstSound(same);
  expect(same.slice(start, start + end - from)).toEqual(noise.slice(from, end).map((value) => Math.fround(value)));

  // At 48 kHz and 44.1 kHz: each tone at its level, and no image of it (24 kHz less its
  // frequency).
  for (const [rate, out] of [
    [48_000, up],
    [44_100, odd],
  ] as const) {
    // A part after the rise and before the fall.
    const part = out.slice(Math.round(rate * 0.05), Math.round(rate * 0.45));
    for (const f of TONES) {
      expect(Math.abs(levelOf(part, rate, f)), `${String(f)} Hz at ${String(rate)} Hz`).toBeLessThan(0.01);
      expect(levelOf(part, rate, 24_000 - f), `the image of ${String(f)} Hz at ${String(rate)} Hz`).toBeLessThan(-85);
    }
  }
});
