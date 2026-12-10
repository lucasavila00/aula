import { expect, test, videosTab } from "../test.ts";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The player makes the video on demand (#1033): about 180 s after the position, and more as the
// position moves. The page is the site of projects/ with the real build and a slow fake narrator
// (controlled-narrator.ts) that takes 50 ms for each speech. The test counts the seconds of speech
// that the narrator gets: each word is 0.3 s.

/** A real video of projects/ of some minutes. */
const VIDEO = "From Request to Video";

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
    const times = words.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
    return { words: times, samples: Math.round(24_000 * seconds) };
  });
  await fakeNarrator(page, controlledNarrator);
  await page.goto("/");
  const main = page.locator("main");
  const seek = page.getByRole("slider", { name: "Seek" });
  const sum = (): number => asked.reduce((total, seconds) => total + seconds, 0);
  await videosTab(page);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  await press(page.getByRole("button", { name: "Pause" }).first());
  // The Transcript tab before the first sound (#1252): the heading of each chapter, and the rows of
  // the chapters that are not narrated are grey, with no times.
  // The series button closes the list of videos, and the tabs of the video show again (#1260).
  await page.locator(".series").click();
  await page.getByRole("tab", { name: "Transcript" }).click();
  // The rows of the Chapters panel, which does not show now.
  const chapters = page.locator("ol.chapters li");
  await expect(chapters.first()).toBeAttached();
  const transcript = page.locator(".transcript");
  await expect(transcript.locator("h3")).toHaveCount(await chapters.count());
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
