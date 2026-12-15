import { videosTab, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { press } from "../controls.ts";
import { narratorSwap } from "../narrator-swap.ts";

// The notice of a voice that is too slow on this device (#1394). The kept voice is a Phonon voice,
// so the page picks nothing and downloads nothing. A fake narrator takes the place of the page's
// narrator (narrator-swap.ts): it answers one cue at a time, each answer 2.5 times the length of
// its speech after the answer before it, so playback holds with any count of workers (the pauses
// between the paragraphs are about half of a chapter, so the speech of the next chapter takes
// longer than the play of a chapter). Each answer
// has the measure of its work: 3 times its length, and the aula-voice reference speech of the
// same cue 0.05 times its length. For aula-voice it answers at once, with no work.
//
// - At the first hold (after the title card) there is no notice: the lead of the run is short.
// - After the hold at the end of chapter 1 (20 s to 30 s of play), the status region names the
//   voice, and the position moves on after it: playback did not stop.
// - Tab gets to "Use aula-voice", and Enter presses it: the kept setting names aula-voice, the
//   Narrator row shows it, the notice hides, and the video plays again.
declare global {
  interface Window {
    /** Each frame while the player held for the speech of a chapter: the text of the indicator,
     * and the kind of the banner then (none: hidden). */
    speakHolds: { text: string; banner: string }[];
  }
}

/** The fixture video of `fixtures/pages/` with five long chapters of six paragraphs. */
const VIDEO = "A Long Music Video";

/** The chapter that a text of the loading indicator names. */
const chapterOf = (text: string): number => Number(/chapter (\d+)/.exec(text)?.[1] ?? NaN);

/** The kept voice: a Phonon voice that speaks English. */
const VOICE = "phonon/zoey";

/** The fake narrator: the seconds of each word of its speech (a paragraph of the fixture is 2.2 s
 * or more, and a chapter plays for 20 s to 30 s), how slow it is, and the work that it says. */
const NARRATOR = { word: 0.08, slow: 2.5, work: 3, reference: 0.05 };

test("a voice that is too slow on this device: the notice at a hold for its speech, and 'Use aula-voice' plays on with it", async ({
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
    window.speakHolds = [];
    /** When the fake answers last: each answer comes after the one before it. */
    let free = 0;
    window.aulaNarrator = (port) => {
      port.addEventListener(
        "message",
        ({ data: { id, words: given, voice } }: MessageEvent<{ id: number; words: string[]; voice: string }>) => {
          const rate = 24_000;
          const words = given.map((text, i) => ({
            text,
            start: i * narrator.word,
            end: (i + 1) * narrator.word,
          }));
          const length = narrator.word * Math.max(1, given.length);
          const samples = new Float32Array(Math.round(rate * length));
          for (let i = 0; i < samples.length; i++) samples[i] = 0.1 * Math.sin((2 * Math.PI * 220 * i) / rate);
          const answer = (work: object) => {
            port.postMessage({ kind: "speech", id, samples, sampleRate: rate, words, sentences: null, ...work }, [
              samples.buffer,
            ]);
          };
          if (voice === "aula/aula") {
            answer({});
            return;
          }
          const now = window.performance.now();
          free = Math.max(free, now) + 1000 * narrator.slow * length;
          setTimeout(() => {
            answer({
              work: {
                seconds: narrator.work * length,
                reference: { work: narrator.reference * length, seconds: length },
              },
            });
          }, free - now);
        },
      );
      port.start();
    };
    // The holds for the speech of a chapter, while the video plays, and the banner then.
    const watch = (): void => {
      const main = document.querySelector("main");
      const busy = document.querySelector<HTMLElement>("main .player .busy");
      const box = document.querySelector<HTMLElement>("main .player .recommend");
      if (main?.dataset["playback"] === "playing" && busy?.dataset["wait"] === "speak" && busy.textContent) {
        window.speakHolds.push({ text: busy.textContent, banner: box?.hidden ? "none" : (box?.dataset["kind"] ?? "") });
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  }, NARRATOR);
  await page.goto("/a-long-music-video/");
  await videosTab(page);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const notice = page.getByRole("status").filter({ hasText: "is too slow on this device" });
  await expect(notice).toBeVisible({ timeout: 150_000 });
  await expect(notice).toHaveText(/Zoey is too slow on this device\. aula-voice plays without pauses\./);
  await expect(page.locator("main .player .recommend")).toHaveAttribute("data-kind", "slow");
  // The notice shows at the first frame of the hold, and the indicator after its delay (`DELAY` of
  // playback.ts): wait for a frame of the hold with both.
  await waitForPage(page, () => window.speakHolds.some((hold) => hold.banner === "slow"), undefined, {
    timeout: 30_000,
  });
  const holds = await page.evaluate(() => window.speakHolds);
  // The first hold is for chapter 1, after the title card: no notice there.
  expect(holds.length).toBeGreaterThan(0);
  expect(holds.filter((hold) => chapterOf(hold.text) === 1).every((hold) => hold.banner !== "slow")).toBe(true);
  // The notice came at the hold for the speech of chapter 2.
  expect(chapterOf(holds.find((hold) => hold.banner === "slow")?.text ?? "")).toBe(2);
  // Playback did not stop: the position moves on after the notice.
  const seek = page.locator(".seek");
  const at = Number(await seek.inputValue());
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 90_000 }).toBeGreaterThan(at + 1);
  // Tab gets to "Use aula-voice", and Enter presses it.
  const use = notice.getByRole("button", { name: "Use aula-voice" });
  await expect(notice.getByRole("button", { name: "Keep Zoey" })).toBeVisible();
  await page.locator("body").focus();
  for (let i = 0; i < 40; i++) {
    if (await use.evaluate((button) => button === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(use).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main .player .recommend")).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("/aula.narrator"))).toContain("aula/aula");
  // The video plays again, with aula-voice.
  const after = Number(await seek.inputValue());
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 60_000 }).toBeGreaterThan(after + 1);
  await press(page.getByRole("button", { name: "Settings" }));
  const menu = page.getByRole("menu", { name: "Settings" });
  await expect(menu.getByRole("menuitem", { name: /^Narrator/ })).toContainText("aula-voice");
});
