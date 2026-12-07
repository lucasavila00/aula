import { expect, test } from "@playwright/test";
import { mainThreadTasks, TRACE_CATEGORIES } from "../main-thread.ts";

// The main thread of the page stays free while a video plays and builds (#393). The page plays a
// real video of the Pages build while its cues arrive and its chapters change: it starts at the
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

/** A real video of projects/ with many chapters. */
const VIDEO = "From Chapter Module to Video";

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
  await page.addInitScript((speakMs: number) => {
    /** The speech of the words `given`: silence with even word times. */
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- an init script runs in the page, with only its own scope
    const speech = (given: string[]) => {
      const words = given.map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
      return { words, samples: new Float32Array(Math.round(24_000 * 0.3 * Math.max(1, words.length))) };
    };
    // The narrator workers (Vite's assets/worker-<hash>.js and assets/aula-voice-worker-<hash>.js)
    // are a fake. The page gives it a port to the build: the requests come on that port, and the
    // fake answers on it.
    class FakeNarrator extends EventTarget {
      postMessage({ port }: { port?: MessagePort }): void {
        // The page's second message is the weight file: the fake needs no model.
        if (!port) return;
        port.addEventListener(
          "message",
          ({ data: { id, kind, words: given } }: MessageEvent<{ id: number; kind: string; words: string[] }>) => {
            // The clock of a cue: the length and the word times of its speech, at once.
            if (kind === "time") {
              const { words, samples } = speech(given);
              port.postMessage({ kind: "timing", id, samples: samples.length, sampleRate: 24_000, words });
              return;
            }
            setTimeout(() => {
              const { words, samples } = speech(given);
              port.postMessage({ kind: "speech", id, samples, sampleRate: 24_000, words }, [samples.buffer]);
            }, speakMs);
          },
        );
        port.start();
      }
      terminate(): void {
        // Nothing to stop.
      }
    }
    Object.defineProperty(window, "Worker", {
      value: new Proxy(Worker, {
        construct: (real, args: [URL | string, WorkerOptions?]) =>
          /\/assets\/(?:aula-voice-)?worker-[^/]*\.js$/.test(String(args[0]))
            ? new FakeNarrator()
            : Reflect.construct(real, args),
      }),
    });
  }, SPEAK_MS);
  await page.goto("/");
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  // During playback the test reads the page only with CSS selectors: a query by role reads the
  // whole tree of the page (the SVG of the pictures too), and that work would count as long tasks
  // of the page.
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await browser.startTracing(page, { categories: TRACE_CATEGORIES });
  // The title card, then into chapter 1.
  await page.waitForTimeout(15_000);
  // Jumps into chapters that are not built: each is a change of scene, and the chapter arrives.
  for (const index of [3, 5, 2]) {
    await main.locator(".chapters button").nth(index).click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await page.waitForTimeout(8_000);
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
