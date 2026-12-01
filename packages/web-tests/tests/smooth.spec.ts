import { expect, test } from "@playwright/test";

// The main thread of the page stays free while a video plays and builds (#393). The page plays a
// real video of the Pages build while its cues arrive and its chapters change: it starts at the
// title card, plays into chapter 1, then jumps to other chapters that are not built yet. A
// `PerformanceObserver` records each long task of the main thread (a task longer than 50 ms).
// The test fails on any long task during playback.
//
// The narrator is a fake in place of the narrator workers, so CI downloads no model. It speaks
// each cue after a short time, as a fast narrator does: the cues arrive while the video plays.
declare global {
  interface Window {
    /** The long tasks of the main thread: their start and duration, in milliseconds. */
    longTasks: { start: number; duration: number }[];
  }
}

/** A real video of projects/ with many chapters. */
const VIDEO = "From Chapter Module to Video";

/** Milliseconds that the fake narrator takes for each cue. */
const SPEAK_MS = 300;

test("no long task on the main thread while a video plays, its cues arrive and its chapters change", async ({
  page,
}) => {
  test.setTimeout(4 * 60_000);
  await page.addInitScript((speakMs: number) => {
    window.longTasks = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.longTasks.push({ start: entry.startTime, duration: entry.duration });
    }).observe({ type: "longtask", buffered: true });
    /** The speech of `text`: silence with even word times. */
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- an init script runs in the page, with only its own scope
    const speech = (text: string) => {
      const words = [...text.matchAll(/\S+/g)].map((m, i) => ({
        text: m[0],
        char: m.index,
        start: i * 0.3,
        end: i * 0.3 + 0.25,
      }));
      return { words, samples: new Float32Array(Math.round(24_000 * 0.3 * Math.max(1, words.length))) };
    };
    // The narrator workers (Vite's assets/worker-<hash>.js and assets/tiny-voca-worker-<hash>.js)
    // are a fake. The page gives it a port to the build: the requests come on that port, and the
    // fake answers on it.
    class FakeNarrator extends EventTarget {
      postMessage({ port }: { port: MessagePort }): void {
        port.addEventListener("message", ({ data: { id, text } }: MessageEvent<{ id: number; text: string }>) => {
          setTimeout(() => {
            const { words, samples } = speech(text);
            port.postMessage({ kind: "speech", id, samples, sampleRate: 24_000, words }, [samples.buffer]);
          }, speakMs);
        });
        port.start();
        port.postMessage({ kind: "status", text: "" });
      }
      terminate(): void {
        // Nothing to stop.
      }
    }
    Object.defineProperty(window, "Worker", {
      value: new Proxy(Worker, {
        construct: (real, args: [URL | string, WorkerOptions?]) =>
          /\/assets\/(?:tiny-voca-)?worker-[^/]*\.js$/.test(String(args[0]))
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
  const from = await page.evaluate(() => window.performance.now());
  // The title card, then into chapter 1 while its cues arrive.
  await page.waitForTimeout(15_000);
  // Jumps into chapters that are not built: each is a change of scene, and its cues arrive.
  for (const index of [3, 5, 2]) {
    await main.locator(".chapters button").nth(index).click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await page.waitForTimeout(8_000);
  }
  await expect(main).toHaveAttribute("data-playback", "playing");
  const tasks = await page.evaluate((start) => window.longTasks.filter((task) => task.start >= start), from);
  const durations = tasks.map((task) => Math.round(task.duration));
  const summary = `${String(tasks.length)} long tasks during playback, longest ${String(Math.max(0, ...durations))} ms, total ${String(durations.reduce((sum, d) => sum + d, 0))} ms: ${durations.join(", ")}`;
  console.log(summary);
  test.info().annotations.push({ type: "long tasks", description: summary });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(durations).toEqual([]);
});
