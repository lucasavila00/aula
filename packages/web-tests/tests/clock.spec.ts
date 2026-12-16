import type { Page } from "@playwright/test";
import { chaptersTab, videosTab, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { narratorSwap } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The sound is the clock of the video (#838). The audio never stops and never starves: the audio
// thread plays the sound from the samples that it has (an audio worklet, #851), and the picture
// follows the sound.
// When the page's thread is busy, the sound plays on, and the picture skips frames to catch up.
//
// The test plays a fixture video with music, with a fake narrator that speaks each cue as a smooth
// tone. An audio worklet records what the page plays (before the output of the page's audio
// context). In the middle of a chapter the test keeps the page's thread busy for 2 s. Then it looks
// at the recording: no gap (a run of silence where the music plays), and no step between two
// samples larger than the steps of the tone and the music. A cue that is spoken while its chapter
// plays never replaces the sound that plays. The time of the
// page jumps by the 2 s after the block: the picture skipped the frames that it could not draw.
//
// The first test looks for clicks (#393): a click is a step in the waveform, a sound that starts
// or stops at full level in the middle of its wave. It records the sound while the page plays,
// pauses, plays again and jumps to other chapters, and the largest step between two samples
// must be no larger than the steps of the tone and the music.
//
// The tests share one page, in order: the page opens and builds the video one time.
//
// The last test seeks while the video plays, and measures the time from the click to the first
// sound of the new place, on the audio clock, from the recording: the sound of the old place falls
// to an exact 0, and the first sample after it that is not 0 is the sound of the new place (the
// music never is exact silence).
declare global {
  interface Window {
    /** The samples that the page played, in blocks, each with its audio time. */
    played: { time: number; samples: Float32Array }[];
    /** The clock of the page's audio context, in seconds. */
    audioClock(): number;
    /** The sample rate of the page's audio context. */
    playedRate: number;
    /** Each sound that the page scheduled: the length of its samples, and the audio times of its
     * start and of its stop. */
    voices: { length: number; start: number; stop: number }[];
  }
}

/** The second fixture video of `fixtures/pages/`, with music and four chapters. */
const VIDEO = "A Second Music Video";

/** The tone of the fake narrator: its frequency and its level. */
const TONE = { hertz: 220, level: 0.3 };

/** The largest step between two samples that the tone and the music make. */
const STEP = 0.05;

/** A run of silence longer than this, in seconds, while the music plays, is a gap. */
const GAP = 0.005;

/** Opens the page with the fake narrator and the recorder of the sound. */
async function recorded(page: Page): Promise<void> {
  await page.addInitScript(narratorSwap);
  await page.addInitScript((tone: typeof TONE) => {
    window.played = [];
    window.voices = [];
    /** The speech of the words `given`: a tone for each word, 0.25 s that rises and falls in 20
     * ms, then 0.05 s of silence. */
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- an init script runs in the page, with only its own scope
    const speech = (given: string[]) => {
      const tones = given.map((_, i) => ({ start: i * 0.3, end: i * 0.3 + 0.25 }));
      const rate = 24_000;
      const samples = new Float32Array(Math.round(rate * 0.3 * Math.max(1, tones.length)));
      const edge = 0.02 * rate;
      for (const word of tones) {
        const from = Math.round(word.start * rate);
        const to = Math.round(word.end * rate);
        for (let i = from; i < to; i++) {
          const envelope = Math.min(1, (i - from) / edge, (to - 1 - i) / edge);
          samples[i] = tone.level * envelope * Math.sin((2 * Math.PI * tone.hertz * (i - from)) / rate);
        }
      }
      // The sample where each word starts.
      return { words: tones.map((word) => Math.round(word.start * rate)), samples, rate };
    };
    // The narrator workers are a fake that speaks the tone on the port to the build worker, as a
    // fast narrator: the cues arrive while the chapter plays.
    class FakeNarrator extends EventTarget {
      postMessage({ port }: { port?: MessagePort | null | undefined }): void {
        if (!port) return;
        port.addEventListener(
          "message",
          ({ data: { id, words: given } }: MessageEvent<{ id: number; words: string[] }>) => {
            setTimeout(() => {
              const { words, samples, rate } = speech(given);
              port.postMessage({ kind: "speech", id, samples, sampleRate: rate, words, sentences: null }, [
                samples.buffer,
              ]);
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
    // renders, with its frame, and posts them in batches.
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
    class Recorded extends AudioContext {
      tap: GainNode;
      constructor(options?: AudioContextOptions | null | undefined) {
        super(options == null ? undefined : options);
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
      override createBufferSource(): AudioBufferSourceNode {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        const stop = source.stop.bind(source);
        const voice = { length: 0, start: 0, stop: Infinity };
        source.start = (
          when?: number | null | undefined,
          offset?: number | null | undefined,
          duration?: number | null | undefined,
        ) => {
          Object.assign(voice, { length: source.buffer?.length ?? 0, start: Math.max(when ?? 0, this.currentTime) });
          window.voices.push(voice);
          start(
            when == null ? undefined : when,
            offset == null ? undefined : offset,
            duration == null ? undefined : duration,
          );
        };
        source.stop = (when?: number | null | undefined) => {
          voice.stop = Math.max(when ?? 0, this.currentTime);
          stop(when == null ? undefined : when);
        };
        return source;
      }
    }
    Object.defineProperty(window, "AudioContext", { value: Recorded });
  }, TONE);
  await page.goto("/a-long-music-video/");
}

/** Plays the video until its sound plays. */
async function play(page: Page): Promise<void> {
  await videosTab(page);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
}

/** The steps and the gaps of the sound that the page played from audio time `from` to `to`. */
function faults(page: Page, from: number, to: number) {
  return page.evaluate(
    ({ start, stop, step, gap }) => {
      const rate = window.playedRate;
      let previous: number | null | undefined = null;
      let next: number | null | undefined = null;
      /** The holes in the recording: blocks that the tap did not get. */
      let holes = 0;
      let quiet = 0;
      let loudest = 0;
      const steps: { at: number; step: number }[] = [];
      const gaps: { at: number; seconds: number }[] = [];
      for (const { time, samples } of window.played) {
        if (next != null && Math.abs(time - next) > 0.5 / rate) {
          holes++;
          previous = null;
          quiet = 0;
        }
        next = time + samples.length / rate;
        samples.forEach((sample, i) => {
          const at = time + i / rate;
          if (at < start || at > stop) return;
          if (previous != null && Math.abs(sample - previous) > step)
            steps.push({ at, step: Math.abs(sample - previous) });
          // The music never is exact silence: a run of zeros is a gap in the sound.
          if (sample === 0) quiet++;
          else {
            if (quiet / rate > gap) gaps.push({ at, seconds: quiet / rate });
            quiet = 0;
          }
          loudest = Math.max(loudest, Math.abs(sample));
          previous = sample;
        });
      }
      return { steps, gaps, holes, loudest };
    },
    { start: from, stop: to, step: STEP, gap: GAP },
  );
}

/** Waits until the recording has the sound to audio time `to`: the tap posts its blocks in
 * batches. */
async function heard(page: Page, to: number): Promise<void> {
  await waitForPage(
    page,
    (until) => {
      const last = window.played.at(-1);
      return last != null && last.time + last.samples.length / window.playedRate >= until;
    },
    to,
  );
}

/** Waits until the recording has `seconds` of sound after now. */
async function hear(page: Page, seconds: number): Promise<number> {
  const to = (await page.evaluate(() => window.audioClock())) + seconds;
  await heard(page, to);
  return to;
}

/** The start of chapter `index` in seconds, from the clock on its button (whole seconds). */
async function chapterStart(page: Page, index: number): Promise<number> {
  const text = (await page.locator("main .chapters button .at").nth(index).textContent()) ?? "";
  const [minutes = 0, seconds = 0] = text.split(":").map(Number);
  return minutes * 60 + seconds;
}

test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");

test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await recorded(page);
});

test.afterAll(async () => {
  // In the browsers this file skips, the page was never opened.
  await page?.close();
});

test("the sound has no step when it starts, stops and jumps to another chapter", async () => {
  test.setTimeout(4 * 60_000);
  /** Each case of the test, from the audio time of its start. */
  const cases: { name: string; at: number }[] = [];
  const mark = async (name: string): Promise<void> => {
    cases.push({ name, at: await page.evaluate(() => window.audioClock()) });
  };
  await play(page);
  const main = page.locator("main");
  const button = main.locator("button.play");
  // Into chapter 1, which is built while the title plays: at least 1 s after its start.
  await mark("start");
  const into = (await chapterStart(page, 1)) + 2;
  const seek = page.locator(".seek");
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 60_000 }).toBeGreaterThan(into);
  // A pause in the middle of a word, and play again.
  await mark("pause");
  await press(button);
  await expect(main).toHaveAttribute("data-playback", "paused");
  // The fall of the sound, in the recording.
  await hear(page, 0.1);
  await mark("play again");
  await press(button);
  await expect(main).toHaveAttribute("data-playback", "playing");
  await hear(page, 0.5);
  // Jumps to other chapters while words play: a few cues of the chapter arrive one at a time and
  // join. The rows are in the Chapters tab.
  await chaptersTab(page);
  for (const index of [3, 2]) {
    await mark(`jump to chapter ${String(index)}`);
    await main.locator(".chapters button").nth(index).click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    // The last test seeks back from the place where this one ends: keep 3 s here.
    await page.waitForTimeout(3_000);
  }
  await mark("final pause");
  await press(button);
  await expect(main).toHaveAttribute("data-playback", "paused");
  const to = await hear(page, 0.1);
  const found = await faults(page, 0, to);
  /** The case at audio time `at`: the last one that started before it. */
  const caseAt = (at: number): string => cases.findLast((c) => c.at <= at)?.name ?? "before the first case";
  const where = found.steps.map((s) => `${s.at.toFixed(3)} s (${caseAt(s.at)}, ${s.step.toFixed(3)})`).join(", ");
  const summary = `${String(found.steps.length)} steps larger than ${String(STEP)} in the sound: ${where}; cases at ${cases.map((c) => `${c.name} ${c.at.toFixed(2)} s`).join(", ")}; ${String(found.holes)} holes in the recording`;
  console.log(summary);
  test.info().annotations.push({ type: "clicks", description: summary });
  // The tone played: the test heard the sound.
  expect(found.loudest).toBeGreaterThan(TONE.level / 2);
  expect(found.steps).toEqual([]);
});

test("the sound plays on while the page's thread is busy for 2 s, and the picture skips to it", async () => {
  test.setTimeout(4 * 60_000);
  // Play again, in chapter 2. The test waits until the build has made the chapters at the
  // position: then the sound of the next seconds is ready, and a gap can come only from the page.
  // The test looks at the sound from the start of the busy time on. Before it, a gap can be a
  // late cue: the player stops where the narration is late (#859).
  const main = page.locator("main");
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "playing");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 120_000 });
  await page.waitForTimeout(1_000);
  const { start, before, after, busy } = await page.evaluate(async () => {
    const seek = document.querySelector<HTMLInputElement>(".seek");
    const position = (): number => Number(seek?.value ?? NaN);
    const began = window.audioClock();
    const old = position();
    // The page's thread is busy for 2 s: no frame, no message, no timer.
    const end = window.performance.now() + 2_000;
    while (window.performance.now() < end) {
      // Busy.
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return { start: began, before: old, after: position(), busy: window.audioClock() - began };
  });
  // The last test seeks back from the place where this one ends: keep 3 s of play here.
  await page.waitForTimeout(3_000);
  const to = await hear(page, 0);
  const found = await faults(page, start, to);
  // A sound that starts while another audio of the same chapter (the same length) plays: a
  // cross-fade over the sound that plays. The blocks of a chapter follow each other.
  const replaced = await page.evaluate(
    () =>
      window.voices.filter(
        (voice) =>
          voice.length > 1 &&
          voice.stop > voice.start &&
          window.voices.some(
            (other) =>
              other !== voice &&
              other.length === voice.length &&
              other.start < voice.start - 1e-6 &&
              other.stop > voice.start + 1e-6,
          ),
      ).length,
  );
  const summary = `the audio clock ran ${busy.toFixed(2)} s while the page was busy; the time moved from ${before.toFixed(2)} s to ${after.toFixed(2)} s; ${String(found.steps.length)} steps, ${String(found.gaps.length)} gaps, ${String(found.holes)} holes in the recording; ${String(replaced)} sounds replaced while they played; loudest ${found.loudest.toFixed(3)}; steps ${JSON.stringify(found.steps.slice(0, 10))}; gaps ${JSON.stringify(found.gaps.slice(0, 10))}`;
  console.log(summary);
  test.info().annotations.push({ type: "busy page", description: summary });
  // The sound played: the tone of the narrator.
  expect(found.loudest).toBeGreaterThan(TONE.level / 2);
  // The audio clock ran on while the page was busy.
  expect(busy).toBeGreaterThan(1.9);
  // The picture skipped to the sound: the time moved by the 2 s of the block.
  expect(after - before).toBeGreaterThan(1.8);
  expect(replaced).toBe(0);
  expect(found.gaps).toEqual([]);
  expect(found.steps).toEqual([]);
});

test("a seek while the video plays: the sound of the new place starts soon", async () => {
  test.setTimeout(4 * 60_000);
  // The video plays on from the test before: some seconds into chapter 2.
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing");
  const seek = page.locator(".seek");
  const delays: number[] = [];
  for (const back of [3, 2, 4]) {
    const target = Number(await seek.inputValue()) - back;
    const clicked = await page.evaluate(() => window.audioClock());
    await seek.fill(String(target));
    /** The audio time from the click to the first sound of the new place, when the recording has
     * it: the first sample that is not 0 after the first sample that is 0. */
    const delay = (): Promise<number | null | undefined> =>
      page.evaluate((from) => {
        let silent = false;
        for (const { time, samples } of window.played) {
          for (const [i, sample] of samples.entries()) {
            const at = time + i / window.playedRate;
            if (at < from) continue;
            if (!silent) silent = sample === 0;
            else if (sample !== 0) return at - from;
          }
        }
        return null;
      }, clicked);
    await expect.poll(delay).not.toBeNull();
    delays.push((await delay()) ?? Infinity);
    // Play 1 s at the new place before the next seek back.
    await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThanOrEqual(target + 1);
  }
  const summary = `the time from the seek to the first sound: ${delays.map((d) => `${(1000 * d).toFixed(0)} ms`).join(", ")}`;
  console.log(summary);
  test.info().annotations.push({ type: "seek", description: summary });
  // The sound starts at the next block of the audio thread after the seek, with some time for the
  // page's thread (a shared CI runner can be slow).
  for (const delay of delays) expect(delay).toBeLessThan(0.6);
});
