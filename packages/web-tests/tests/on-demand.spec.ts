import { expect, test } from "../test.ts";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The player makes the video on demand (#1033): about 60 s after the position, and more as the
// position moves. The page is the site of projects/ with the real build and a slow fake narrator
// (controlled-narrator.ts) that takes 50 ms for each speech. The test counts the seconds of speech
// that the narrator gets: each word is 0.3 s.

/** A real video of projects/ of some minutes. */
const VIDEO = "From Request to Video";

test("the build makes about 60 s after the position, stops while the position does not move, and goes on during play", async ({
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
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  await page.getByRole("button", { name: "Pause" }).first().click();
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  const start = Number(await seek.inputValue());
  const duration = Number(await seek.getAttribute("max"));
  const made = sum();
  // The speech of 60 s after the position, and at most one chapter more (a chapter is made
  // whole). The pauses between the cues are not speech, so the speech is less than the time.
  expect(made).toBeGreaterThan(20);
  expect(made).toBeLessThan(start + 60 + 70);
  // The build did not make the whole video.
  expect(duration).toBeGreaterThan(made + 30);
  // A position that does not move: no request.
  const count = asked.length;
  await page.waitForTimeout(1_000);
  expect(asked).toHaveLength(count);
  // Play: the position moves, and the build makes more.
  await page.getByRole("button", { name: "Play" }).first().click();
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 60_000 }).toBeGreaterThan(start + 15);
  await expect.poll(sum, { timeout: 30_000 }).toBeGreaterThan(made + 5);
  await page.getByRole("button", { name: "Pause" }).first().click();
});
