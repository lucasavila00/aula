import { openPlaylist, playlistItems } from "../test.ts";
import { expect, test } from "@playwright/test";
import { controlledVoice } from "../controlled-voice.ts";
import { fakeVoice } from "../fake-voice.ts";
import { press } from "../controls.ts";

// The voice speaks on demand (#1033): the minute after the position, and more as the
// position moves. The page is the site of fixtures/pages/ with a fake voice
// (controlled-voice.ts) that takes 50 ms for each sentence. The test counts the seconds of speech
// that the page asks for.

/** The long fixture video of `fixtures/pages/`, of some minutes. */
const VIDEO = "A Long Music Video";

test("the voice speaks about 60 s after the position, stops while the position does not move, and speaks more when it moves", async ({
  page,
}) => {
  test.setTimeout(3 * 60_000);
  /** The seconds of speech of each request to the voice. */
  const asked: number[] = [];
  await page.exposeFunction("narrate", async (_index: number, seconds: number) => {
    asked.push(seconds);
    await new Promise((resolve) => setTimeout(resolve, 50));
    return null;
  });
  await fakeVoice(page, controlledVoice, 0);
  await page.goto("/a-long-music-video/");
  const main = page.locator("main");
  const seek = page.getByRole("slider", { name: "Seek" });
  const sum = (): number => asked.reduce((total, seconds) => total + seconds, 0);
  await openPlaylist(page);
  await playlistItems(page).filter({ hasText: VIDEO }).click();
  await press(page.getByRole("button", { name: "Pause" }).first());
  // The transcript has the times of each chapter, also of those that the voice did not speak.
  await page.getByRole("tab", { name: "Transcript" }).click();
  // The rows of the Chapters panel, which does not show now.
  const chapters = page.locator(".chapters li");
  await expect(chapters.first()).toBeAttached();
  const transcript = page.locator(".transcript");
  await expect(transcript.locator("h2")).toHaveCount(await chapters.count());
  await expect(transcript.locator("section").last().locator(".cue .at").first()).toBeVisible();
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  const start = Number(await seek.inputValue());
  const duration = Number(await seek.getAttribute("max"));
  const made = sum();
  // The speech of the 60 s after the position, and some seconds more. The pauses between the sentences are not speech.
  expect(made).toBeGreaterThan(20);
  expect(made).toBeLessThan(start + 60 + 20);
  // The voice did not speak the whole video.
  expect(duration).toBeGreaterThan(made + 30);
  // A position that does not move: no request.
  const count = asked.length;
  await page.waitForTimeout(1_000);
  expect(asked).toHaveLength(count);
  // A seek 50 s on, in the ready part: the voice speaks the 50 s after its end.
  await seek.fill(String(start + 50));
  await expect.poll(sum, { timeout: 30_000 }).toBeGreaterThan(made + 5);
});
