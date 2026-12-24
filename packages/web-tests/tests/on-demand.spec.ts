import { openPlaylist, playlistItems } from "../test.ts";
import { expect, test } from "@playwright/test";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { LONG_PAUSES, press, setNumbers } from "../controls.ts";

// The player makes the video on demand (#1033): about 180 s after the position, and more as the
// position moves. The page is the site of fixtures/pages/ with the real build and a slow fake narrator
// (controlled-narrator.ts) that takes 50 ms for each speech. The test counts the seconds of speech
// that the narrator gets: each word is 0.3 s.

/** The long fixture video of `fixtures/pages/`, of some minutes on the fake clock. */
const VIDEO = "A Long Music Video";

test("the build makes about 180 s after the position, stops while the position does not move, and makes more when it moves", async ({
  page,
}) => {
  test.setTimeout(3 * 60_000);
  /** The seconds of speech of each request to the narrator. */
  const asked: number[] = [];
  await page.exposeFunction("narrate", async (words: string[]) => {
    const seconds = 0.3 * Math.max(1, words.length);
    asked.push(seconds);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const times = words.map((_, i) => Math.round(24_000 * 0.3 * i));
    return { words: times, samples: Math.round(24_000 * seconds) };
  });
  await fakeNarrator(page, controlledNarrator, 0);
  await page.goto("/a-long-music-video/");
  const main = page.locator("main");
  const seek = page.getByRole("slider", { name: "Seek" });
  const sum = (): number => asked.reduce((total, seconds) => total + seconds, 0);
  await openPlaylist(page);
  await playlistItems(page).filter({ hasText: VIDEO }).click();
  await press(page.getByRole("button", { name: "Pause" }).first());
  // The Transcript tab before the first sound (#1252): the heading of each chapter, and the rows of
  // the chapters that are not narrated are grey, with no times.
  await page.getByRole("tab", { name: "Transcript" }).click();
  // The rows of the Chapters panel, which does not show now.
  const chapters = page.locator(".chapters li");
  await expect(chapters.first()).toBeAttached();
  const transcript = page.locator(".transcript");
  await expect(transcript.locator("h2")).toHaveCount(await chapters.count());
  await expect(transcript.locator(".cue.untimed").first()).toBeAttached();
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  // The first chapter is drawn: its rows have times. A far chapter is not narrated yet.
  const first = transcript.locator("section").first();
  await expect(first.locator(".cue.untimed")).toHaveCount(0);
  await expect(first.locator(".cue .at").first()).toBeVisible();
  await expect(transcript.locator(".cue.untimed").first()).toBeAttached();
  const start = Number(await seek.inputValue());
  const duration = Number(await seek.getAttribute("max"));
  const made = sum();
  // The speech of 180 s after the position, and at most one chapter more (a chapter is made
  // whole). The pauses between the cues are not speech, so the speech is less than the time.
  expect(made).toBeGreaterThan(20);
  expect(made).toBeLessThan(start + 180 + 90);
  // The build did not make the whole video.
  expect(duration).toBeGreaterThan(made + 30);
  // A position that does not move: no request.
  const count = asked.length;
  await page.waitForTimeout(1_000);
  expect(asked).toHaveLength(count);
  // A seek 120 s on, in the ready part: the window moves past the end of the ready part, and the
  // build makes more.
  await seek.fill(String(start + 120));
  await expect.poll(sum, { timeout: 30_000 }).toBeGreaterThan(made + 5);
});

test("a change of the pauses makes the video again from the speech that the page has", async ({ page }) => {
  let asked = 0;
  await page.exposeFunction("narrate", (words: string[]) => {
    asked += 1;
    return { words: words.map((_, i) => 7_200 * i), samples: 7_200 * words.length };
  });
  await fakeNarrator(page, controlledNarrator, 0);
  // A video that is all in the part that the build makes.
  await page.goto("/a-late-video/");
  const main = page.locator("main");
  const length = () => page.getByRole("slider", { name: "Seek" }).getAttribute("max").then(Number);
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  const before = { asked, length: await length() };
  expect(before.asked).toBeGreaterThan(20);
  await setNumbers(page, /^Pauses/, LONG_PAUSES);
  await expect.poll(length).toBeGreaterThan(before.length + 5);
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.locator(".chapters li")).toHaveCount(4);
  expect(asked).toBe(before.asked);
});
