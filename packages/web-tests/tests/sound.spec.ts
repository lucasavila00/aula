import { expect, test } from "@playwright/test";

// The sound of the page has no clicks (#393). A click is a step in the waveform: a sound that
// starts or stops at full level in the middle of its wave. The fake narrator speaks each cue as a
// smooth tone (a sine wave that rises and falls at its ends), so the samples of the narration
// have no step. The test records what the page plays (a tap before the output of the page's
// audio context) while the page plays a video, its cues arrive, it pauses, plays again and jumps
// to other chapters. Then it looks for the largest step between two samples: it must be no larger
// than the steps of the tone itself.
declare global {
  interface Window {
    /** The samples that the page played, in blocks, each with its audio time. */
    played: { time: number; samples: Float32Array }[];
    /** The sample rate of the page's audio context. */
    playedRate: number;
  }
}

/** A real video of projects/ with many chapters. */
const VIDEO = "From Chapter Module to Video";

/** The tone of the fake narrator: its frequency and its level. */
const TONE = { hertz: 220, level: 0.3 };

test("the sound has no step when it starts, stops, grows and jumps to another chapter", async ({ page }) => {
  test.setTimeout(4 * 60_000);
  await page.addInitScript((tone: typeof TONE) => {
    window.played = [];
    /** The speech of `text`: a tone for each word, 0.25 s that rises and falls in 20 ms, then
     * 0.05 s of silence, with these word times. */
    const speech = (text: string) => {
      const words = [...text.matchAll(/\S+/g)].map((m, i) => ({
        text: m[0],
        char: m.index,
        start: i * 0.3,
        end: i * 0.3 + 0.25,
      }));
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
      postMessage({ port }: { port: MessagePort }): void {
        port.addEventListener("message", ({ data: { id, text } }: MessageEvent<{ id: number; text: string }>) => {
          setTimeout(() => {
            const { words, samples, rate } = speech(text);
            port.postMessage({ kind: "speech", id, samples, sampleRate: rate, words }, [samples.buffer]);
          }, 300);
        });
        port.start();
        port.postMessage({ kind: "status", text: "" });
      }
      terminate(): void {
        // Nothing to stop.
      }
    }
    Object.defineProperty(window, "Worker", {
      value: new Proxy(Worker, {
        construct: (real, args: [URL | string, WorkerOptions?]) =>
          /\/assets\/(?:tiny-voca-)?worker-[^/]*\.js$/.test(String(args[0]))
            ? new FakeNarrator()
            : Reflect.construct(real, args),
      }),
    });
    // The page's audio context, with a tap before its output: the page connects to `destination`,
    // and the tap records each block of samples.
    class Recorded extends AudioContext {
      tap: GainNode;
      constructor(options?: AudioContextOptions) {
        super(options);
        window.playedRate = this.sampleRate;
        this.tap = this.createGain();
        this.tap.connect(super.destination);
        // oxlint-disable-next-line typescript/no-deprecated -- the simplest tap: Chromium runs it
        const recorder = this.createScriptProcessor(4096, 1, 1);
        recorder.addEventListener("audioprocess", (event) => {
          window.played.push({ time: event.playbackTime, samples: event.inputBuffer.getChannelData(0).slice() });
        });
        this.tap.connect(recorder);
        recorder.connect(super.destination);
      }
      override get destination(): AudioDestinationNode {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page only connects to it
        return this.tap as unknown as AudioDestinationNode;
      }
    }
    Object.defineProperty(window, "AudioContext", { value: Recorded });
  }, TONE);
  await page.goto("/");
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  const main = page.locator("main");
  const play = main.locator("button.play");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // Into chapter 1 while its cues arrive: the sound grows.
  await page.waitForTimeout(10_000);
  // A pause in the middle of a word, and play again.
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.waitForTimeout(500);
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "playing");
  await page.waitForTimeout(3_000);
  // Jumps to other chapters while words play.
  for (const index of [3, 2]) {
    await main.locator(".chapters button").nth(index).click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await page.waitForTimeout(6_000);
  }
  await play.click();
  const { steps, gaps, loud } = await page.evaluate(() => {
    const rate = window.playedRate;
    let previous: number | null = null;
    /** The audio time where the next block starts, when no block is missing. */
    let next: number | null = null;
    let missing = 0;
    let loudest = 0;
    const found: { at: number; step: number }[] = [];
    for (const { time, samples } of window.played) {
      // A slow machine can skip a block of the tap: the test does not compare the samples on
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
  const summary = `${String(steps.length)} steps larger than 0.05 in the sound (largest ${Math.max(0, ...steps.map((s) => s.step)).toFixed(3)}) at seconds ${steps.map((s) => s.at.toFixed(2)).join(", ")}; ${String(gaps)} holes in the recording`;
  console.log(summary);
  test.info().annotations.push({ type: "clicks", description: summary });
  // The tone played: the test heard the sound.
  expect(loud).toBeGreaterThan(TONE.level / 2);
  expect(steps).toEqual([]);
});
