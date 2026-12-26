import { readdirSync } from "node:fs";
import path from "node:path";

import { expect } from "@playwright/test";
import { FIXTURES_SITE } from "../sites.ts";
import { test } from "../test.ts";

// What the player's sound processor renders in each browser (#1109, #1110): the built module of
// the player's audio worklet (aula-player's player-worklet.ts) in an audio context, with the gain
// node of the page. A recorder node takes the output of the gain on the audio thread, so each
// sample is there; nothing is connected to the destination, so no sound goes to a device. The
// player opens its context at the browser's default rate (webaudio.ts), and the paint worker mixes the
// sound at that rate: the processor gets a mix at the rate of the context and plays it from its
// start. At the default rate, at 48 kHz and at 44.1 kHz, the output is the samples of the mix: no
// filter, no resample, no change of level.

declare global {
  interface Window {
    /** The outputs of the processor, when the click on the test's button has made them. */
    rendered?: Promise<{ rate: number; mix: number[]; output: number[] }[]> | null | undefined;
  }
}

/** The path of the built worklet module in the site. */
function workletPath(): string {
  const files = readdirSync(FIXTURES_SITE, { recursive: true, encoding: "utf8" });
  const found = files.filter((file) => /(^|\/)player-worklet-[\w-]+\.js$/.test(file));
  if (found.length !== 1) throw new Error(`the site has ${String(found.length)} player worklet modules`);
  return `/${(found[0] ?? "").split(path.sep).join("/")}`;
}

/** The first sample that is not 0. */
const firstSound = (values: readonly number[]): number => values.findIndex((value) => value !== 0);

test("the player's processor plays the mix as it is, at the browser's default rate, at 48 kHz and at 44.1 kHz", async ({
  page,
}) => {
  await page.goto("/");
  const module = workletPath();
  // A button whose click (a user gesture: the browser starts an audio context only after one)
  // makes the renders.
  await page.evaluate(
    ({ module: url }) => {
      const recorder = `registerProcessor("recorder", class extends AudioWorkletProcessor {
        process(inputs) { this.port.postMessage(Float32Array.from(inputs[0]?.[0] ?? new Float32Array(128))); return true; }
      });`;
      const recorderUrl = URL.createObjectURL(new Blob([recorder], { type: "text/javascript" }));
      /** A mix at `rate`: 0.1 s of silence, then 0.4 s of a seeded noise (every frequency of the
       * band). */
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function: it cannot use the test file's scope
      const mixAt = (rate: number): number[] => {
        let seed = 12_345;
        const next = (): number => {
          seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
          return seed / 4_294_967_296 - 0.5;
        };
        const silence = Math.round(rate * 0.1);
        return Array.from({ length: Math.round(rate * 0.5) }, (_, i) => (i < silence ? 0 : 0.5 * next()));
      };
      /** The mix and the output of the processor in a context at `rate` (the default rate when
       * undefined), with the player's options: from the first sample that is not 0, for the length
       * of the mix and 0.1 s. */
      const run = async (
        rate: number | undefined | null,
      ): Promise<{ rate: number; mix: number[]; output: number[] }> => {
        const context = new AudioContext(
          rate == null ? { latencyHint: "playback" } : { latencyHint: "playback", sampleRate: rate },
        );
        const mix = mixAt(context.sampleRate);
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
        const want = mix.length + Math.round(0.1 * context.sampleRate);
        const out: number[] = [];
        const done = new Promise<void>((resolve) => {
          record.port.addEventListener("message", (event: MessageEvent<Float32Array>) => {
            if (out.length === 0 && event.data.every((value) => value === 0)) return;
            out.push(...event.data);
            if (out.length >= want) resolve();
          });
        });
        record.port.start();
        const seconds = mix.length / context.sampleRate;
        const chapters = [{ index: 0, start: 0, from: 0, samples: Float32Array.from(mix) }];
        const audio = {
          kind: "audio",
          generation: 1,
          rate: context.sampleRate,
          speed: 1,
          shift: 0,
          chapters,
          drop: [],
          limit: seconds,
        };
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
        node.port.postMessage(audio);
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
        node.port.postMessage({ kind: "play", id: 1, at: 0, limit: seconds });
        await context.resume();
        await done;
        await context.close();
        return { rate: context.sampleRate, mix, output: out.slice(0, want) };
      };
      const button = document.createElement("button");
      button.textContent = "render";
      button.id = "render";
      async function renderAll() {
        const renders = [];
        for (const rate of [undefined, 48_000, 44_100]) renders.push(await run(rate));
        return renders;
      }
      button.addEventListener("click", () => {
        window.rendered = renderAll();
      });
      document.body.append(button);
    },
    { module },
  );
  await page.locator("#render").click();
  const renders = await page.evaluate(() => {
    if (!window.rendered) throw new Error("the click made no render");
    return window.rendered;
  });
  expect(renders.slice(1).map((r) => r.rate)).toEqual([48_000, 44_100]);
  for (const { rate, mix, output } of renders) {
    // From the first sound, each sample is the mix's (as a 32-bit float), to the fall of the gain
    // before the end (the last 10 ms).
    const from = firstSound(mix);
    const end = mix.length - Math.round(0.01 * rate);
    const start = firstSound(output);
    expect(output.slice(start, start + end - from), `at ${String(rate)} Hz`).toEqual(
      mix.slice(from, end).map((value) => Math.fround(value)),
    );
  }
});
