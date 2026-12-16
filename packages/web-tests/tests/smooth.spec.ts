import { chaptersTab, videosTab } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { mainThreadTasks, TRACE_CATEGORIES } from "../main-thread.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The main thread of the page stays free while a video plays and builds (#393). The page plays a
// fixture video of the pages site while its cues arrive and its chapters change: it starts at the
// title card, plays into chapter 1, then jumps to other chapters that are not built yet. A
// Chromium trace records each task of the main thread during playback. The test fails on a long
// task: a task that uses more than 50 ms of CPU time (the browser's limit of a long task).
//
// The limit is on the CPU time of the task, not on its wall time. On a shared CI runner the system
// sometimes stops the main thread in a task to run other work (the build worker, the other
// processes of the runner): the task's wall time then goes over 50 ms with no change in the page's
// work (#421). The test prints each task that goes over 50 ms of wall time or of CPU time, with its
// longest steps (timers, frames, events, scripts, style and layout).
//
// The narrator is a fake in place of the narrator workers, so CI downloads no model. It gives the
// clock of a cue at once, and speaks each cue after a short time, as a fast narrator does: the
// drawings and the cue sounds arrive while the video plays.

/** The second fixture video of `fixtures/pages/`, with four chapters. */
const VIDEO = "A Second Music Video";

/** Milliseconds that the fake narrator takes for each cue. */
const SPEAK_MS = 300;

/** The CPU time of a long task, in milliseconds. */
const LONG_TASK_MS = 50;

test("no long task on the main thread while a video plays, and its drawings and cue sounds arrive", async ({
  page,
  browser,
  browserName,
}) => {
  // The trace of the main thread is a Chromium trace: other browsers have none.
  test.skip(browserName !== "chromium", "the main-thread trace needs Chromium");
  test.setTimeout(4 * 60_000);
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
  await page.goto("/a-long-music-video/");
  await videosTab(page);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  // During playback the test reads the page only with CSS selectors: a query by role reads the
  // whole tree of the page (the SVG of the pictures too), and that work would count as long tasks
  // of the page.
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The jumps below click the rows of the Chapters tab.
  await chaptersTab(page);
  /** The start of each chapter in seconds, from the clock on its row (whole seconds). */
  const starts: number[] = [];
  for (const at of await main.locator(".chapters button .at").allTextContents()) {
    const [minutes = 0, seconds = 0] = at.split(":").map(Number);
    starts.push(minutes * 60 + seconds);
  }
  /** The position of the video in seconds, from the seek bar (a CSS selector, as above). */
  const position = (): Promise<number> => main.locator(".seek").inputValue().then(Number);
  /** Plays 2 s into chapter `index`: its drawing arrived and its sound plays there. */
  const intoChapter = async (index: number): Promise<void> => {
    await expect.poll(position, { timeout: 60_000 }).toBeGreaterThanOrEqual((starts[index] ?? 0) + 2);
    await expect(main.locator(".stage > canvas.frame")).toHaveAttribute("data-index", String(index), {
      timeout: 60_000,
    });
  };
  await browser.startTracing(page, { categories: TRACE_CATEGORIES });
  // The title card, then into chapter 1.
  await intoChapter(1);
  // Jumps into chapters that are not built: each is a change of scene, and the chapter arrives.
  for (const index of [3, 2]) {
    await main.locator(".chapters button").nth(index).click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await intoChapter(index);
  }
  await expect(main).toHaveAttribute("data-playback", "playing");
  const { tasks, count, maxWall, maxCpu } = mainThreadTasks(await browser.stopTracing(), LONG_TASK_MS);
  const long = tasks.filter((task) => task.cpu > LONG_TASK_MS);
  const lines = [
    `${String(count)} tasks of the main thread during playback. ${String(tasks.length)} over ${String(LONG_TASK_MS)} ms of wall time or CPU time, ${String(long.length)} over ${String(LONG_TASK_MS)} ms of CPU time. The longest task: ${maxWall.toFixed(1)} ms wall, the most CPU time of a task: ${maxCpu.toFixed(1)} ms.`,
    ...tasks.flatMap((task) => [
      `- ${task.wall.toFixed(1)} ms wall, ${task.cpu.toFixed(1)} ms CPU, at ${task.start.toFixed(0)} ms:`,
      ...task.steps.map((step) => `    ${step}`),
    ]),
  ];
  console.log(lines.join("\n"));
  test.info().annotations.push({ type: "long tasks", description: lines.join("\n") });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(long.map((task) => Math.round(task.cpu))).toEqual([]);
});
