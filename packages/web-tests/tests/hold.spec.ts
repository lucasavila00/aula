import { videosTab, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { narratorSwap } from "../narrator-swap.ts";

// The player never plays up to a gap (#1022). When fewer than 2 s of ready sound are ahead of the
// position, it holds: the state `waiting`, with the loading indicator and its reason. The sound
// falls to 0 in a few milliseconds where it plays, before the ready part ends. It plays again
// when 2 s are ready.
//
// The test plays a fixture video with music, with a fake narrator that is slower than real time: it
// speaks each cue as a smooth tone, and its speech comes 1.2 times the length of the speech after
// the request (a Phonon voice on a slow CPU). An audio worklet records what the page plays
// (before the output of the page's audio context), and the test logs each message between the
// page and the player's worklet. During play, the page's thread is busy for 1 s.
//
// - The player holds, with the indicator "Making the speech of chapter <n>…", and it plays again: the
//   position moves on after the holds.
// - The sound never comes to the end of the ready part: the worklet never says that it stalled.
// - Each run of silence in the recording (the music never is exact silence) starts at a hold:
//   just after a pause of the worklet.
// - No step between two samples is larger than the steps of the tone and the music: no click.
// - After the busy second, the picture caught up with the sound.
declare global {
  interface Window {
    /** The samples that the page played, in blocks, each with its audio time. */
    played: { time: number; samples: Float32Array }[];
    /** The clock of the page's audio context, in seconds. */
    audioClock(): number;
    /** The sample rate of the page's audio context. */
    playedRate: number;
    /** The commands of the page to the player's worklet (play and pause), and its stalls, at
     * their audio time. */
    transport: { kind: string; clock: number }[];
    /** The texts of the loading indicator while the video played, at their audio time. */
    holds: { clock: number; wait: string; text: string }[];
  }
}

/** The second fixture video of `fixtures/pages/`, with music. */
const VIDEO = "A Second Music Video";

/** The tone of the fake narrator, and how slow it is: its speech comes `slow` times the length of
 * the speech after the request. */
const NARRATOR = { hertz: 220, level: 0.3, slow: 1.2 };

/** The largest step between two samples that the tone and the music make. */
const STEP = 0.05;

/** A run of silence longer than this, in seconds, is a gap or a hold. */
const GAP = 0.005;

test("a slow narrator: the player holds with the indicator, and the sound has no gap and no step", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Chromium only");
  test.setTimeout(3 * 60_000);
  await page.addInitScript(narratorSwap);
  await page.addInitScript((narrator: typeof NARRATOR) => {
    window.played = [];
    window.transport = [];
    window.holds = [];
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
          samples[i] = narrator.level * envelope * Math.sin((2 * Math.PI * narrator.hertz * (i - from)) / rate);
        }
      }
      // The sample where each word starts.
      return { words: Uint32Array.from(tones, (word) => Math.round(word.start * rate)), samples, rate };
    };
    // The narrator: the speech of a cue (its clock too) `slow` times its length after the
    // request, on each worker of the pool. A chapter is drawn when each of its cues has its
    // speech, so the player holds before a chapter whose longest cue is longer than what is ready.
    window.aulaNarrator = (port) => {
      port.addEventListener(
        "message",
        ({ data: { id, words: given } }: MessageEvent<{ id: number; words: string[] }>) => {
          const { words, samples, rate } = speech(given);
          setTimeout(
            () => {
              port.postMessage({ kind: "speech", id, samples, sampleRate: rate, words, sentences: undefined }, [
                samples.buffer,
              ]);
            },
            (1000 * narrator.slow * samples.length) / rate,
          );
        },
      );
      port.start();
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
    }
    Object.defineProperty(window, "AudioContext", { value: Recorded });
    // The messages of the player's worklet: the commands of the page and the stalls.
    class Watched extends AudioWorkletNode {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions | null | undefined) {
        super(context, name, options == null ? undefined : options);
        if (name !== "aula-player") return;
        const post = this.port.postMessage.bind(this.port);
        Object.defineProperty(this.port, "postMessage", {
          value: (message: { kind: string }, transfer: Transferable[]) => {
            if (message.kind !== "audio") window.transport.push({ kind: message.kind, clock: context.currentTime });
            // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
            post(message, transfer);
          },
        });
        this.port.addEventListener("message", (event: MessageEvent<{ kind: string }>) => {
          if (event.data.kind === "stalled") window.transport.push({ kind: "stalled", clock: context.currentTime });
        });
      }
    }
    Object.defineProperty(window, "AudioWorkletNode", { value: Watched });
    // The loading indicator while the video plays: the holds.
    const watch = (): void => {
      const main = document.querySelector("main");
      const busy = document.querySelector<HTMLElement>("main .player .busy");
      const wait = busy?.dataset["wait"];
      if (main?.dataset["playback"] === "playing" && wait && busy.textContent) {
        window.holds.push({ clock: window.audioClock(), wait, text: busy.textContent });
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  }, NARRATOR);
  await page.goto("/a-long-music-video/");
  const main = page.locator("main");
  await videosTab(page);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const seek = page.locator(".seek");
  // The start of chapter 1 in seconds, from the clock on its row (whole seconds).
  const [minutes = 0, seconds = 0] = ((await page.locator("main .chapters button .at").nth(1).textContent()) ?? "")
    .split(":")
    .map(Number);
  const chapter1 = minutes * 60 + seconds;
  // The video plays with holds: as soon as the player has held for the speech of chapter 1, and
  // plays again with no indicator, the position comes into chapter 1, after the title card.
  await waitForPage(page, () => window.holds.some((hold) => hold.wait === "speak"), undefined);
  await expect.poll(() => page.locator("main .player .busy").textContent(), { timeout: 60_000 }).toBe("");
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 90_000 }).toBeGreaterThan(chapter1 + 1);
  // The player held with the indicator, and played again.
  const holds = await page.evaluate(() => window.holds);
  expect(holds.length).toBeGreaterThan(0);
  // The clock of a cue is its speech: a chapter is drawn when all its cues are spoken, so the
  // player waits for the speech of the next chapter.
  expect(holds.map((hold) => hold.wait)).toContain("speak");
  expect(holds.find((hold) => hold.wait === "speak")?.text).toMatch(
    /^Making the speech of chapter \d+… \d+\/\d+ cues?$/,
  );
  // The page's thread is busy for 1 s while the sound plays: the sound plays on, and the picture
  // catches up with it (the indicator is gone, above, so the sound is ready when the second comes).
  const busy = await page.evaluate(async () => {
    const bar = document.querySelector<HTMLInputElement>(".seek");
    const position = (): number => Number(bar?.value ?? NaN);
    const began = window.audioClock();
    const before = position();
    const end = window.performance.now() + 1_000;
    while (window.performance.now() < end) {
      // Busy.
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return { began, moved: position() - before, clock: window.audioClock() - began };
  });
  // The recording has 1 s of the sound after the busy second.
  await waitForPage(
    page,
    (until) => {
      const last = window.played.at(-1);
      return last != null && last.time + last.samples.length / window.playedRate >= until;
    },
    busy.began + busy.clock + 1,
  );
  const found = await page.evaluate(
    ({ step, gap }) => {
      const rate = window.playedRate;
      let previous: number | null | undefined = null;
      let next: number | null | undefined = null;
      let holes = 0;
      let quiet = 0;
      let loudest = 0;
      let sounded = false;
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
          if (previous != null && Math.abs(sample - previous) > step)
            steps.push({ at, step: Math.abs(sample - previous) });
          // The music never is exact silence: a run of zeros after the first sound is a gap or a
          // hold.
          if (sample === 0) quiet++;
          else {
            if (sounded && quiet / rate > gap) gaps.push({ at: at - quiet / rate, seconds: quiet / rate });
            sounded = true;
            quiet = 0;
          }
          loudest = Math.max(loudest, Math.abs(sample));
          previous = sample;
        });
      }
      return { steps, gaps, holes, loudest, transport: window.transport };
    },
    { step: STEP, gap: GAP },
  );
  const pauses = found.transport.filter((t) => t.kind === "pause").map((t) => t.clock);
  /** A run of silence that does not start just after a pause of the worklet: a gap. */
  const unheld = found.gaps.filter((g) => !pauses.some((p) => g.at > p - 0.05 && g.at < p + 0.25));
  const summary = `${String(holds.length)} frames with the indicator while it played (${[...new Set(holds.map((h) => h.wait))].join(", ")}); ${String(pauses.length)} pauses of the worklet; ${String(found.transport.filter((t) => t.kind === "stalled").length)} stalls; ${String(found.gaps.length)} runs of silence, ${String(unheld.length)} not at a hold; ${String(found.steps.length)} steps; ${String(found.holes)} holes in the recording; the busy second: the clock ran ${busy.clock.toFixed(2)} s, the time moved ${busy.moved.toFixed(2)} s; loudest ${found.loudest.toFixed(3)}; steps ${JSON.stringify(found.steps.slice(0, 5))}; gaps ${JSON.stringify(unheld.slice(0, 5))}`;
  console.log(summary);
  test.info().annotations.push({ type: "hold", description: summary });
  // The tone played: the test heard the narrator.
  expect(found.loudest).toBeGreaterThan(NARRATOR.level / 2);
  expect(found.transport.filter((t) => t.kind === "stalled")).toEqual([]);
  expect(unheld).toEqual([]);
  expect(found.steps).toEqual([]);
  expect(busy.clock).toBeGreaterThan(0.9);
  expect(busy.moved).toBeGreaterThan(0.8);
});
