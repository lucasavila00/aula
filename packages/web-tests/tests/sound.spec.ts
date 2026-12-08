import { expect, test } from "@playwright/test";
import { narratorSwap } from "../narrator-swap.ts";

// The sound of the page has no clicks (#393). A click is a step in the waveform: a sound that
// starts or stops at full level in the middle of its wave. The fake narrator speaks each cue as a
// smooth tone (a sine wave that rises and falls at its ends), so the samples of the narration
// have no step. The test records what the page plays (an audio worklet before the output of the page's
// audio context) while the page plays a video, its cues arrive one at a time and join, it pauses,
// plays again and jumps to other chapters. Then it looks for the largest step between two samples: it must be no larger
// than the steps of the tone itself.
declare global {
  interface Window {
    /** The samples that the page played, in blocks, each with its audio time. */
    played: { time: number; samples: Float32Array }[];
    /** The clock of the page's audio context, in seconds. */
    audioClock(): number;
    /** The sample rate of the page's audio context. */
    playedRate: number;
  }
}

/** A real video of projects/ with many chapters. */
const VIDEO = "From Chapter Module to Video";

/** The tone of the fake narrator: its frequency and its level. */
const TONE = { hertz: 220, level: 0.3 };

test("the sound has no step when it starts, stops and jumps to another chapter", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await page.addInitScript(narratorSwap);
  await page.addInitScript((tone: typeof TONE) => {
    window.played = [];
    /** The speech of the words `given`: a tone for each word, 0.25 s that rises and falls in 20 ms, then
     * 0.05 s of silence, with these word times. */
    const speech = (given: string[]) => {
      const words = given.map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
      const rate = 24_000;
      const samples = new Float32Array(Math.round(rate * 0.3 * Math.max(1, words.length)));
      const edge = 0.02 * rate;
      for (const word of words) {
        const from = Math.round(word.start * rate);
        const to = Math.round(word.end * rate);
        for (let i = from; i < to; i++) {
          const envelope = Math.min(1, (i - from) / edge, (to - 1 - i) / edge);
          samples[i] = tone.level * envelope * Math.sin((2 * Math.PI * tone.hertz * (i - from)) / rate);
        }
      }
      return { words, samples, rate };
    };
    // The narrator workers are a fake that speaks the tone on the port to the build worker.
    class FakeNarrator extends EventTarget {
      postMessage({ port }: { port?: MessagePort }): void {
        // The page's second message is the weight file: the fake needs no model.
        if (!port) return;
        port.addEventListener(
          "message",
          ({ data: { id, kind, words: given } }: MessageEvent<{ id: number; kind: string; words: string[] }>) => {
            // The clock of a cue: the length and the word times of its speech, at once.
            if (kind === "time") {
              const { words, samples, rate } = speech(given);
              port.postMessage({ kind: "timing", id, samples: samples.length, sampleRate: rate, words });
              return;
            }
            setTimeout(() => {
              const { words, samples, rate } = speech(given);
              port.postMessage({ kind: "speech", id, samples, sampleRate: rate, words }, [samples.buffer]);
            }, 300);
          },
        );
        port.start();
      }
      terminate(): void {
        // Nothing to stop.
      }
    }
    window.aulaNarrator = (port) => {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- the method of the fake
      new FakeNarrator().postMessage({ port });
    };
    // An audio worklet on the audio thread: it gets each block of 128 samples that the graph
    // renders, with its frame, and posts them in batches. (A script processor runs on the page's
    // thread, and a slow machine skips some of its blocks.)
    const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor {
      constructor() { super(); this.batch = []; this.start = 0; }
      process(inputs) {
        if (this.batch.length === 0) this.start = currentFrame;
        const channel = inputs[0]?.[0];
        this.batch.push(channel ? channel.slice() : new Float32Array(128));
        if (this.batch.length === 64) {
          const samples = new Float32Array(this.batch.length * 128);
          this.batch.forEach((block, i) => samples.set(block, i * 128));
          this.port.postMessage({ frame: this.start, samples }, [samples.buffer]);
          this.batch = [];
        }
        return true;
      }
    });`;
    const module = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
    // The page's audio context, with a tap before its output: the page connects to `destination`,
    // and the tap records what it plays.
    class Recorded extends AudioContext {
      tap: GainNode;
      constructor(options?: AudioContextOptions) {
        super(options);
        window.playedRate = this.sampleRate;
        window.audioClock = () => this.currentTime;
        this.tap = this.createGain();
        this.tap.connect(super.destination);
        const rate = this.sampleRate;
        void this.audioWorklet.addModule(module).then(() => {
          const recorder = new AudioWorkletNode(this, "tap");
          recorder.port.addEventListener("message", (event: MessageEvent<{ frame: number; samples: Float32Array }>) => {
            window.played.push({ time: event.data.frame / rate, samples: event.data.samples });
          });
          recorder.port.start();
          this.tap.connect(recorder);
          recorder.connect(super.destination);
        });
      }
      override get destination(): AudioDestinationNode {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page only connects to it
        return this.tap as unknown as AudioDestinationNode;
      }
    }
    Object.defineProperty(window, "AudioContext", { value: Recorded });
  }, TONE);
  await page.goto("/");
  /** Each case of the test, from the audio time of its start. */
  const cases: { name: string; at: number }[] = [];
  const mark = async (name: string): Promise<void> => {
    cases.push({ name, at: await page.evaluate(() => window.audioClock()) });
  };
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  const main = page.locator("main");
  const play = main.locator("button.play");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // Into chapter 1, which is built while the title plays.
  await mark("start");
  await page.waitForTimeout(10_000);
  // A pause in the middle of a word, and play again.
  await mark("pause");
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.waitForTimeout(500);
  await mark("play again");
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "playing");
  await page.waitForTimeout(2_000);
  // Jumps to other chapters while words play.
  for (const index of [3, 2]) {
    await mark(`jump to chapter ${String(index)}`);
    await main.locator(".chapters button").nth(index).click();
    // A few cues of the chapter: they arrive one at a time and join.
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await page.waitForTimeout(3_000);
  }
  await mark("final pause");
  await play.click();
  await page.waitForTimeout(500);
  const { steps, gaps, loud } = await page.evaluate(() => {
    const rate = window.playedRate;
    let previous: number | null = null;
    /** The audio time where the next block starts, when no block is missing. */
    let next: number | null = null;
    let missing = 0;
    let loudest = 0;
    const found: { at: number; step: number }[] = [];
    for (const { time, samples } of window.played) {
      // A block that the tap did not get: the test does not compare the samples on
      // both sides of the hole. That is a hole in the recording, not in the page's sound.
      if (next !== null && Math.abs(time - next) > 0.5 / rate) {
        missing++;
        previous = null;
      }
      samples.forEach((sample, i) => {
        const step = previous === null ? 0 : Math.abs(sample - previous);
        if (step > 0.05) found.push({ at: time + i / rate, step });
        loudest = Math.max(loudest, Math.abs(sample));
        previous = sample;
      });
      next = time + samples.length / rate;
    }
    return { steps: found, gaps: missing, loud: loudest };
  });
  /** The case at audio time `at`: the last one that started before it. */
  const caseAt = (at: number): string => cases.findLast((c) => c.at <= at)?.name ?? "before the first case";
  const where = steps.map((s) => `${s.at.toFixed(3)} s (${caseAt(s.at)}, ${s.step.toFixed(3)})`).join(", ");
  const summary = `${String(steps.length)} steps larger than 0.05 in the sound: ${where}; cases at ${cases.map((c) => `${c.name} ${c.at.toFixed(2)} s`).join(", ")}; ${String(gaps)} holes in the recording`;
  console.log(summary);
  test.info().annotations.push({ type: "clicks", description: summary });
  // The tone played: the test heard the sound.
  expect(loud).toBeGreaterThan(TONE.level / 2);
  expect(steps).toEqual([]);
});
