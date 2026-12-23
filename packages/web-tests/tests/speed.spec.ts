import type { Page } from "@playwright/test";

import { openPlaylist, playlistItems, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The speed of the player (#1151), on the site of the fixtures: the Speed row of the settings menu,
// the kept setting, and a video at 2×. A fake narrator speaks each word as a tone of 220 Hz (at
// once, so the player never waits for it), and an audio worklet records what the page plays. At
// 2× the time of the video goes 2 seconds for each second of the audio clock, and the tone keeps
// its pitch: the engine stretches the sound with no change of pitch (crates/aula-stage/src/
// stretch.rs). The video has no music, so the recording is the tone and silence.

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

/** A video of the fixtures with no music. */
const VIDEO = "Bank Funding and Solvency";

/** The tone of the fake narrator. */
const TONE = 220;

/** The fake narrator: each word is a tone of `hertz` for 0.25 s, with edges of 20 ms, then 0.05 s
 * of silence. And the recorder of the sound. */
function toneAndRecorder(hertz: number): void {
  window.played = [];
  window.aulaNarrator = (port) => {
    port.addEventListener(
      "message",
      ({ data: { id, words: given } }: MessageEvent<{ id: number; words: string[] }>) => {
        const tones = given.map((_, i) => ({ start: i * 0.3, end: i * 0.3 + 0.25 }));
        const rate = 24_000;
        const samples = new Float32Array(Math.round(rate * 0.3 * Math.max(1, tones.length)));
        const edge = 0.02 * rate;
        for (const word of tones) {
          const from = Math.round(word.start * rate);
          const to = Math.round(word.end * rate);
          for (let i = from; i < to; i++) {
            const envelope = Math.min(1, (i - from) / edge, (to - 1 - i) / edge);
            samples[i] = 0.3 * envelope * Math.sin((2 * Math.PI * hertz * (i - from)) / rate);
          }
        }
        // The sample where each word starts.
        const words = Uint32Array.from(tones, (word) => Math.round(word.start * rate));
        port.postMessage(
          {
            kind: "speech",
            id,
            samples,
            sampleRate: rate,
            seconds: samples.length / rate,
            words,
            sentences: undefined,
          },
          [samples.buffer],
        );
      },
    );
    port.start();
  };
  // An audio worklet on the audio thread gets each block that the graph renders, with its frame.
  const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor {
    process(inputs) {
      const channel = inputs[0]?.[0];
      this.port.postMessage({ frame: currentFrame, samples: channel ? channel.slice() : new Float32Array(128) });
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
}

/** The pitch of each word that the page played from audio time `from` to `to`: the rate of the
 * rising zero crossings in the middle half of each run of sound longer than 40 ms. */
const pitches = (page: Page, from: number, to: number): Promise<number[]> =>
  page.evaluate(
    ({ start, stop }) => {
      const rate = window.playedRate;
      const samples: number[] = [];
      for (const block of window.played) {
        block.samples.forEach((sample, i) => {
          const at = block.time + i / rate;
          if (at >= start && at < stop) samples.push(sample);
        });
      }
      // The runs of sound: a word, between two runs of 5 ms of silence.
      const runs: [number, number][] = [];
      let begin: number | null | undefined = null;
      let quiet = 0;
      samples.forEach((sample, i) => {
        if (Math.abs(sample) > 1e-4) {
          begin ??= i;
          quiet = 0;
        } else if (begin != null && ++quiet > 0.005 * rate) {
          runs.push([begin, i - quiet]);
          begin = null;
        }
      });
      return runs
        .filter(([a, b]) => b - a > 0.04 * rate)
        .map(([a, b]) => {
          const first = a + Math.floor((b - a) / 4);
          const last = b - Math.floor((b - a) / 4);
          const ups: number[] = [];
          for (let i = first + 1; i < last; i++) if ((samples[i - 1] ?? 0) < 0 && (samples[i] ?? 0) >= 0) ups.push(i);
          const span = (ups.at(-1) ?? 0) - (ups[0] ?? 0);
          return ((ups.length - 1) * rate) / span;
        });
    },
    { start: from, stop: to },
  );

/** The position of the video and the audio clock at one moment: the first frame where the value
 * of the seek bar changes. While the video plays, the page writes that value only when the whole
 * second of the time changes (view.ts), so between two writes it is up to 1 s of video old. At
 * the frame of a write it is the position at that frame, and the clock is read in the same frame
 * (or the next one, the same way at each call: the order of the two frame callbacks does not
 * change), so the two numbers are of one moment. */
const moment = (page: Page): Promise<{ at: number; clock: number }> =>
  page.evaluate(async () => {
    const seek = document.querySelector<HTMLInputElement>(".seek");
    if (!seek) throw new Error("no seek bar");
    const old = seek.value;
    const changed = (): Promise<void> =>
      new Promise((resolve) => {
        const frame = (): void => {
          if (seek.value === old) requestAnimationFrame(frame);
          else resolve();
        };
        requestAnimationFrame(frame);
      });
    await changed();
    return { at: Number(seek.value), clock: window.audioClock() };
  });

test("the Speed row of the settings menu: 2× is kept, and the video plays 2 seconds a second with the pitch of the voice", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await fakeNarrator(page, toneAndRecorder, TONE);
  await page.goto("/bank-funding-and-solvency/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", /^(paused|idle)$/);
  await openPlaylist(page);
  await playlistItems(page).filter({ hasText: VIDEO }).click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "paused");

  await test.step("the Speed row opens its submenu; a pick of 2× checks it, shows it in the row and keeps it", async () => {
    await press(page.getByRole("button", { name: "Settings" }));
    const menu = page.getByRole("menu", { name: "Settings" });
    await menu.getByRole("menuitem", { name: "Speed: Auto · 1×" }).click();
    const speeds = page.getByRole("menu", { name: "Speed" });
    await expect(speeds.getByRole("menuitemradio", { name: "1×", exact: true })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await speeds.getByRole("menuitemradio", { name: "2×" }).click();
    await expect(speeds.getByRole("menuitemradio", { name: "2×" })).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => localStorage.getItem("/aula.speed"))).toBe('{"speed":2}');
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("menuitem", { name: "Speed: 2×" })).toBeFocused();
    await page.keyboard.press("Escape");
  });

  await test.step("at 2× the video plays 2 seconds for each second of the audio clock", async () => {
    await press(main.locator("button.play"));
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
    // The build has made the sound of the next minutes at 2×: the player does not wait for it.
    await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
    const before = await moment(page);
    await expect
      .poll(async () => Number(await page.locator(".seek").inputValue()), { timeout: 30_000 })
      .toBeGreaterThanOrEqual(before.at + 4);
    const after = await moment(page);
    await expect(main).toHaveAttribute("data-playback", "playing");
    const ratio = (after.at - before.at) / (after.clock - before.clock);
    expect(
      ratio,
      `${String(after.at - before.at)} video seconds in ${String(after.clock - before.clock)} s`,
    ).toBeGreaterThan(1.8);
    expect(ratio).toBeLessThan(2.2);
    // The tone of each word keeps its pitch.
    await waitForPage(
      page,
      (until) => {
        const last = window.played.at(-1);
        return last != null && last.time >= until;
      },
      after.clock,
    );
    const words = await pitches(page, before.clock, after.clock);
    expect(words.length).toBeGreaterThan(5);
    for (const hertz of words) expect(Math.abs(hertz - TONE) / TONE, `${String(hertz)} Hz`).toBeLessThan(0.03);
  });

  await test.step("a new page has the kept speed", async () => {
    await page.reload();
    await expect(main).toHaveAttribute("data-playback", /^(paused|idle)$/);
    await press(page.getByRole("button", { name: "Settings" }));
    await expect(page.getByRole("menuitem", { name: "Speed: 2×" })).toBeVisible();
  });
});

test("a pick of 2× during play, away from the start, with the build done: playback goes on at the same place, with no error screen (#1219)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await fakeNarrator(page, toneAndRecorder, TONE);
  await page.goto("/bank-funding-and-solvency/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", /^(paused|idle)$/);
  await openPlaylist(page);
  await playlistItems(page).filter({ hasText: VIDEO }).click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const seek = page.getByRole("slider", { name: "Seek" });
  const target = Number(await seek.getAttribute("max")) * 0.5;
  await seek.fill(String(target));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  // The build has made the window at 1×, and stopped: the pick comes to a build that does not work.
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  // The drawn chapters replace the estimated lengths, and the position keeps its place in its
  // chapter: it is near the target, far from the start.
  const before = Number(await seek.inputValue());
  expect(before).toBeGreaterThan(target / 2);

  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menu", { name: "Settings" }).getByRole("menuitem", { name: "Speed: Auto · 1×" }).click();
  await page.getByRole("menu", { name: "Speed" }).getByRole("menuitemradio", { name: "2×" }).click();
  await page.keyboard.press("Escape");

  // The build mixes the window again at 2×, and the player goes on from its place.
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 30_000 }).toBeGreaterThan(before + 4);
  await expect(main).toHaveAttribute("data-playback", "playing");
  await expect(page.getByRole("alert")).toBeHidden();
});
