import type { Page } from "@playwright/test";

import { openPlaylist, playlistItems, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fakeVoice, toneVoice } from "../fake-voice.ts";
import { press } from "../controls.ts";
import { recordSound } from "../sound-recorder.ts";

// The speed of the player (#1151), on the site of the fixtures: the Speed row of the settings menu,
// the kept setting, and a video at 3×, the fastest speed. A fake voice says tones of 220 Hz (at
// once, so the player never waits for it), and an audio worklet records what the page plays. At
// 3× the time of the video goes 3 seconds for each second of the audio clock, and the tone keeps
// its pitch: the engine stretches the sound with no change of pitch (crates/aula-sound/src/
// stretch.rs). The video has no music, so the recording is the tone and silence.

/** A video of the fixtures with no music. */
const VIDEO = "Bank Funding and Solvency";

/** The tone of the fake voice (`toneVoice`), in hertz. */
const TONE = 220;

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

test("the Speed row of the settings menu: 3× is kept, and the video plays 3 seconds a second with the pitch of the voice", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await fakeVoice(page, toneVoice, 0);
  await page.addInitScript(recordSound);
  await page.goto("/bank-funding-and-solvency/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", /^(paused|idle)$/);
  await openPlaylist(page);
  await playlistItems(page).filter({ hasText: VIDEO }).click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "paused");

  await test.step("the Speed row opens its submenu; a pick of 3× checks it, shows it in the row and keeps it", async () => {
    await press(page.getByRole("button", { name: "Settings" }));
    const menu = page.getByRole("menu", { name: "Settings" });
    await menu.getByRole("menuitem", { name: "Speed: Auto · 1×" }).click();
    const speeds = page.getByRole("menu", { name: "Speed" });
    await expect(speeds.getByRole("menuitemradio", { name: "1×", exact: true })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await speeds.getByRole("menuitemradio", { name: "3×" }).click();
    await expect(speeds.getByRole("menuitemradio", { name: "3×" })).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => localStorage.getItem("aula.speed"))).toBe('{"speed":3}');
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("menuitem", { name: "Speed: 3×" })).toBeFocused();
    await page.keyboard.press("Escape");
  });

  await test.step("at 3× the video plays 3 seconds for each second of the audio clock", async () => {
    await press(main.locator("button.play"));
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
    // The sound of the next minute is made at 3×: the player does not wait for it.
    await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
    const before = await moment(page);
    await expect
      .poll(async () => Number(await page.locator(".seek").inputValue()), { timeout: 30_000 })
      .toBeGreaterThanOrEqual(before.at + 9);
    const after = await moment(page);
    await expect(main).toHaveAttribute("data-playback", "playing");
    const ratio = (after.at - before.at) / (after.clock - before.clock);
    expect(
      ratio,
      `${String(after.at - before.at)} video seconds in ${String(after.clock - before.clock)} s`,
    ).toBeGreaterThan(2.7);
    expect(ratio).toBeLessThan(3.3);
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
    await expect(page.getByRole("menuitem", { name: "Speed: 3×" })).toBeVisible();
  });
});

test("a pick of 2× during play, away from the start, with the sound made: playback goes on at the same place, with no error screen (#1219)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await fakeVoice(page, toneVoice, 0);
  await page.addInitScript(recordSound);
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
  // The sound around the position is made at 1×: the pick comes when nothing is in work.
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  const before = Number(await seek.inputValue());
  expect(before).toBeGreaterThan(target / 2);

  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menu", { name: "Settings" }).getByRole("menuitem", { name: "Speed: Auto · 1×" }).click();
  await page.getByRole("menu", { name: "Speed" }).getByRole("menuitemradio", { name: "2×" }).click();
  await page.keyboard.press("Escape");

  // The sound is made again at 2×, and the player goes on from its place.
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 30_000 }).toBeGreaterThan(before + 4);
  await expect(main).toHaveAttribute("data-playback", "playing");
  await expect(page.getByRole("alert")).toBeHidden();
});
