import { videosTab } from "../test.ts";
import { expect, test } from "@playwright/test";
import { press } from "../controls.ts";
import { narratorSwap } from "../narrator-swap.ts";

// The button "Use aula-voice" of a voice that is too slow on this device. The kept voice is a Phonon
// voice, so the page picks nothing and downloads nothing. A fake narrator takes the place of the
// page's narrator (narrator-swap.ts): it answers one cue at a time, each answer 2.5 times the length
// of its speech after the answer before it, so playback holds for the speech of each chapter with
// any count of workers. For aula-voice it answers at once.
//
// - After 30 s of holds for speech, "Use aula-voice" shows under the loading indicator.
// - A click on it keeps aula-voice: the Narrator row shows it, and the video plays again.

/** The fixture video of `fixtures/pages/` with five long chapters of six paragraphs. */
const VIDEO = "A Long Music Video";

/** The kept voice: a Phonon voice that speaks English. */
const VOICE = "phonon/zoey";

/** The fake narrator: the seconds of each word of its speech, and how slow it is. */
const NARRATOR = { word: 0.08, slow: 2.5 };

test("a voice that is too slow on this device: 'Use aula-voice' under the indicator after 30 s of holds for its speech, and it plays on with aula-voice", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Chromium only");
  test.setTimeout(4 * 60_000);
  await page.addInitScript((voice: string) => {
    localStorage.setItem("/aula.narrator", JSON.stringify({ _tag: "picked", narrator: voice }));
  }, VOICE);
  await page.addInitScript(narratorSwap);
  await page.addInitScript((narrator: typeof NARRATOR) => {
    /** When the fake answers last: each answer comes after the one before it. */
    let free = 0;
    window.aulaNarrator = (port) => {
      port.addEventListener(
        "message",
        ({ data: { id, words: given, voice } }: MessageEvent<{ id: number; words: string[]; voice: string }>) => {
          const rate = 24_000;
          const words = Uint32Array.from({ length: given.length }, (_, i) => Math.round(rate * i * narrator.word));
          const length = narrator.word * Math.max(1, given.length);
          const samples = new Float32Array(Math.round(rate * length));
          for (let i = 0; i < samples.length; i++) samples[i] = 0.1 * Math.sin((2 * Math.PI * 220 * i) / rate);
          const answer = () => {
            port.postMessage({ kind: "speech", id, samples, sampleRate: rate, words, sentences: undefined }, [
              samples.buffer,
            ]);
          };
          if (voice === "aula/aula") {
            answer();
            return;
          }
          const now = window.performance.now();
          free = Math.max(free, now) + 1000 * narrator.slow * length;
          setTimeout(answer, free - now);
        },
      );
      port.start();
    };
  }, NARRATOR);
  await page.goto("/a-long-music-video/");
  await videosTab(page);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const use = page.locator("main .player .waits .voice-slow");
  await expect(use).toBeVisible({ timeout: 150_000 });
  await expect(use).toHaveText("Use aula-voice");
  const seek = page.locator(".seek");
  await use.click();
  expect(await page.evaluate(() => localStorage.getItem("/aula.narrator"))).toContain("aula/aula");
  // The video plays again, with aula-voice.
  const after = Number(await seek.inputValue());
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 60_000 }).toBeGreaterThan(after + 1);
  await press(page.getByRole("button", { name: "Settings" }));
  const menu = page.getByRole("menu", { name: "Settings" });
  await expect(menu.getByRole("menuitem", { name: /^Narrator/ })).toContainText("aula-voice");
});
