import { execFileSync } from "node:child_process";
import { existsSync, mkdtempDisposableSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page, Request } from "@playwright/test";

import { expect, test } from "../test.ts";
import { HOSTED_WEIGHTS, newHostedPage } from "../hosts.ts";
import { PROJECTS_SITE } from "../sites.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator, narratorSwap } from "../narrator-swap.ts";

// The public website, made as the Pages workflow makes it (`aula site projects/`, see sites.ts) and
// served as static files. The page lists the real videos of projects/ from the prebuilt
// `bundle.json` that the command wrote (without loading `esbuild-wasm`), and opens one: it narrates
// and plays it. A zip opens with the file button, which lazily loads `esbuild-wasm`. The page
// narrates with aula-voice. The test puts a fake in place of the narrator worker: CI downloads no model. It answers each speech with silence and even word
// times, or with an error that stops the app. It answers each clock (`time`) at once, with the
// length and the word times of the speech: the clock of a fake is the clock of its speech.
declare global {
  interface Window {
    /** The fake narrator of the tests: the time of each of the words of a cue and the number of
     * silent samples, or the error of a failed speech. */
    fakeNarrator(words: string[]): Promise<{ words: unknown[]; samples: number } | { error: string }>;
    /** The page's audio, as a browser stops it in the background. */
    fakeAudio: FakeAudio;
    /** The time (`window.performance.now()`) of each speech request to the fake narrator, and of each
     * answer. */
    speakTimes: { asked: number[]; answered: number[] };
    /** Each start of the sound of the page: the time (`performance.now()`) when the page hears
     * of it, and when it starts to play. */
    soundStarts: { scheduled: number; plays: number }[];
    /** The names of the workers that a test page made. */
    workerUrls?: string[];
    /** Each text that the loading indicator showed. */
    busyShown?: string[];
    /** The animation frames that a test holds: while `paused`, the page draws no frame. */
    heldFrames?: { paused: boolean; queue: FrameRequestCallback[]; real: (callback: FrameRequestCallback) => number };
  }
}

/** The controls of the page's audio contexts. The test hides and shows the page. While the page
 * is hidden, the system interrupts each context: its state is "interrupted" and its clock stops.
 * The interruption ends later, when the test calls `end`, and the context is then "suspended":
 * nothing starts it again. While a context is interrupted, `resume()` stays pending until the
 * context runs (WebKit, `mode` "pending") or rejects (Chromium, `mode` "reject"). In `mode`
 * "silent", `resume()` rejects while interrupted, and the end of the interruption sends no
 * `statechange` and starts nothing: the page must see the change itself (WebKit, #862). */
interface FakeAudio {
  mode: "pending" | "reject" | "silent";
  /** While set, `resume()` rejects with this message: the browser does not start the sound. */
  failure: string | null;
  /** The count of the starts of the sound, and of the audio sources that the page started. */
  starts: number;
  /** The count of `resume()` calls made while a context was interrupted (Safari needs these). */
  resumesWhileInterrupted: number;
  /** Resolves when the clock of each context has stopped. */
  hide(): Promise<void>;
  show(): void;
  /** Ends the interruption of each context. */
  end(): void;
  /** Suspends each context, with no interruption. */
  suspend(): Promise<void>;
}

test.describe.configure({ mode: "serial" });

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
let page: Page;
/** Request pathnames observed on the main `page` before any zip is opened. */
const siteRequests: string[] = [];

/** The texts the page asked the fake narrator to speak: the words of each cue, joined with one
 * space. */
const spoken: string[] = [];

/** A text that the fake narrator holds until the test releases it: a slow narrator. */
let held: { text: string; released: Promise<void>; release: () => void } | null = null;
const hold = (text: string): void => {
  const { promise, resolve } = Promise.withResolvers<void>();
  held = { text, released: promise, release: resolve };
};

/** While set, the fake narrator holds every text until the test releases it. `waiting` counts
 * the texts that it holds. */
let gate: { released: Promise<void>; release: () => void; waiting: number } | null = null;
const holding = (): { released: Promise<void>; release: () => void; waiting: number } => {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { released: promise, release: resolve, waiting: 0 };
};

/** While set, the fake narrator answers `left` more texts, and holds each text after them until
 * the test releases it. A text that it holds already does not count. */
let allowance: { left: number; released: Promise<void>; release: () => void } | null = null;

/** While set, the fake narrator fails each speech with this error. */
let failure: string | null = null;

/** Milliseconds that the fake narrator takes for each speech. */
let speakMs = 0;

/** A real video of projects/. */
const VIDEO = { name: "from-chapter-module-to-video", title: "From Chapter Module to Video", number: 2 };

/** A real video of projects/ with a long last chapter (about 1 minute). */
const SEEK_VIDEO = "From Request to Video";

/** Zips of short examples, made with `aula bundle` before the tests. The folder goes after the
 * last test. */
const ZIP_FOLDER = mkdtempDisposableSync(join(tmpdir(), "aula-pages-"));
const ZIP_DIR = ZIP_FOLDER.path;
const ZIP = join(ZIP_DIR, "equity-formula.zip");
const TWO_COLUMNS_ZIP = join(ZIP_DIR, "two-columns.zip");

test.beforeAll(async ({ browser }) => {
  execFileSync("node", [join(ROOT, "packages/aula-cli-src/src/cli.ts"), "bundle", "examples/equity-formula", ZIP], {
    cwd: ROOT,
  });
  execFileSync(
    "node",
    [join(ROOT, "packages/aula-cli-src/src/cli.ts"), "bundle", "examples/two-columns", TWO_COLUMNS_ZIP],
    { cwd: ROOT },
  );
  page = await newHostedPage(browser);
  page.on("request", (request) => {
    siteRequests.push(new URL(request.url()).pathname);
  });
  await page.exposeFunction("fakeNarrator", async (given: string[]) => {
    const text = given.join(" ");
    if (held?.text === text) await held.released;
    if (allowance) {
      if (allowance.left > 0) allowance.left--;
      else await allowance.released;
    }
    if (gate) {
      gate.waiting++;
      await gate.released;
    }
    if (failure !== null) return { error: failure };
    if (speakMs > 0) await new Promise((resolve) => setTimeout(resolve, speakMs));
    spoken.push(text);
    const words = given.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
    return { words, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await page.addInitScript(narratorSwap);
  await page.addInitScript(() => {
    // The narrator is a fake that calls `fakeNarrator` (narrator-swap.ts); the build is real. The
    // fake gets the port of the build: the requests come on it, and the fake posts its answers
    // there.
    class FakeNarrator extends EventTarget {
      port: MessagePort | null = null;
      /** The messages before the port. */
      early: unknown[] = [];
      post(data: unknown, transfer: Transferable[] = []): void {
        if (this.port) this.port.postMessage(data, transfer);
        else this.early.push(data);
      }
      postMessage({ port }: { port?: MessagePort }): void {
        // The page's second message is the weight file: the fake needs no model.
        if (!port) return;
        this.port = port;
        port.addEventListener("message", (event: MessageEvent<{ id: number; kind: string; words: string[] }>) => {
          if (event.data.kind === "time") this.time(event.data);
          else this.speak(event.data);
        });
        port.start();
        for (const data of this.early.splice(0)) port.postMessage(data);
      }
      /** The clock of `words`: the length and the word times of their speech. */
      time({ id, words }: { id: number; words: string[] }): void {
        const times = words.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
        const samples = Math.round(24_000 * 0.3 * Math.max(1, words.length));
        this.post({ kind: "timing", id, samples, sampleRate: 24_000, words: times });
      }
      speak({ id, words }: { id: number; words: string[] }): void {
        window.speakTimes.asked.push(window.performance.now());
        void window.fakeNarrator(words).then((answer) => {
          window.speakTimes.answered.push(window.performance.now());
          if ("error" in answer) {
            this.post({ kind: "error", message: answer.error, stack: "" });
            return;
          }
          const samples = new Float32Array(answer.samples);
          this.post({ kind: "speech", id, samples, sampleRate: 24_000, words: answer.words }, [samples.buffer]);
        });
      }
      terminate(): void {
        // The real worker stops: nothing to stop in the fake.
      }
    }
    window.aulaNarrator = (port) => {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- the method of the fake
      new FakeNarrator().postMessage({ port });
    };
    window.speakTimes = { asked: [], answered: [] };
    window.soundStarts = [];
    // Each start of the sound: a segment of the clock of the player's worklet where the position
    // moves, from audio time `time`.
    class Watched extends AudioWorkletNode {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
        super(context, name, options);
        if (name !== "aula-player") return;
        this.port.addEventListener(
          "message",
          (event: MessageEvent<{ kind: string; moving?: boolean; time: number }>) => {
            if (event.data.kind !== "segment" || !event.data.moving) return;
            const scheduled = window.performance.now();
            window.fakeAudio.starts++;
            window.soundStarts.push({
              scheduled,
              plays: scheduled + Math.max(0, event.data.time - context.currentTime) * 1000,
            });
          },
        );
      }
    }
    Object.defineProperty(window, "AudioWorkletNode", { value: Watched });
  });
  await page.addInitScript(() => {
    // Each audio context of the page, as a browser stops it in the background (FakeAudio).
    const contexts: Interruptible[] = [];
    let hidden = false;
    class Interruptible extends AudioContext {
      interrupted = false;
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
      override createBufferSource(): AudioBufferSourceNode {
        const source = super.createBufferSource();
        const start = source.start.bind(source);
        source.start = (...args) => {
          window.fakeAudio.starts++;
          start(...args);
        };
        return source;
      }
      override resume(): Promise<void> {
        const { failure: refused, mode } = window.fakeAudio;
        if (refused !== null) return Promise.reject(new DOMException(refused, "NotAllowedError"));
        if (this.interrupted) window.fakeAudio.resumesWhileInterrupted++;
        if (!this.interrupted) return super.resume();
        if (mode === "reject" || mode === "silent") {
          return Promise.reject(new DOMException("Cannot resume an interrupted AudioContext.", "InvalidStateError"));
        }
        return new Promise((resolve) => {
          const running = (): void => {
            if (this.state !== "running") return;
            this.removeEventListener("statechange", running);
            resolve();
          };
          this.addEventListener("statechange", running);
        });
      }
    }
    // The state is "interrupted" while the context is interrupted.
    Object.defineProperty(Interruptible.prototype, "state", {
      get(this: Interruptible): unknown {
        return this.interrupted ? "interrupted" : Reflect.get(BaseAudioContext.prototype, "state", this);
      },
    });
    Object.defineProperty(document, "visibilityState", { get: () => (hidden ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { get: () => hidden });
    Object.defineProperty(window, "AudioContext", { value: Interruptible });
    window.fakeAudio = {
      mode: "pending",
      failure: null,
      starts: 0,
      resumesWhileInterrupted: 0,
      hide: async () => {
        hidden = true;
        document.dispatchEvent(new Event("visibilitychange"));
        for (const context of contexts) context.interrupted = true;
        await Promise.all(contexts.map((context) => context.suspend()));
      },
      show: () => {
        hidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
      },
      end: () => {
        for (const context of contexts) {
          if (!context.interrupted) continue;
          // Match Safari: ending the interruption lets the click's pending resume finish and
          // the real context run. Only clearing the flag left the context suspended, so a
          // pending resume that waits for "running" never settled.
          context.interrupted = false;
          if (window.fakeAudio.mode !== "silent") void context.resume();
        }
      },
      suspend: async () => {
        for (const context of contexts) await context.suspend();
      },
    };
  });
  await page.goto("/");
});

test.afterAll(async () => {
  await page.close();
  ZIP_FOLDER.remove();
});

/** The list of videos in the sidebar. */
const videos = () => page.getByRole("list", { name: "Videos" }).getByRole("button");

test("the page lists the real videos in the order of their folders, with numbers", async () => {
  await expect(videos()).toHaveText([
    "1. From Request to Video",
    "2. From Chapter Module to Video",
    "3. Inside the Rust Engine",
  ]);
  // Cold visit: the list needs no esbuild. (The page builds the first video when the engine loads,
  // and its chapters may load MathJax then: the test of the sidebar before the engine checks that
  // the list needs no MathJax (#626), with the engine held.)
  expect(siteRequests.filter((p) => /esbuild/i.test(p))).toEqual([]);
});

test("the page lists the real videos; one click narrates a video and plays it without loading esbuild", async () => {
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  const own = page.getByRole("region", { name: "Your own video" });
  await expect(own.getByRole("button", { name: "Open a folder" })).toHaveCount(0);
  await expect(own.getByRole("button", { name: "Open a .zip file" })).toBeVisible();
  await videos().filter({ hasText: VIDEO.title }).click();
  // The video is the same entry of the list, highlighted: it shows one time.
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await expect(page.locator("nav ol button.on")).toHaveText(`${String(VIDEO.number)}. ${VIDEO.title}`);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).not.toEqual([]);
  expect(siteRequests).toContain("/bundle.json");
  expect(siteRequests.filter((p) => /esbuild/i.test(p))).toEqual([]);
  expect(siteRequests.filter((p) => p.endsWith(".ts"))).toEqual([]);
  expect(siteRequests.filter((p) => p.startsWith("/tree/"))).toEqual([]);
});

test("a seek into a chapter that is not drawn: its sound starts in less than 3 s, after at most 2 speeches", async () => {
  // A narrator that takes 300 ms for each speech.
  speakMs = 300;
  try {
    await page.evaluate(() => {
      window.soundStarts.length = 0;
    });
    await videos().filter({ hasText: SEEK_VIDEO }).click();
    const main = page.locator("main");
    await expect(page.locator("nav ol button.on")).toContainText(SEEK_VIDEO, { timeout: 60_000 });
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    // The title plays: its sound started.
    await page.waitForFunction(() => window.soundStarts.length > 0, null, { timeout: 60_000 });
    // The seek comes while the build waits for a speech: the narrator holds the next speech. So
    // the build is not done, and the speech in progress at the seek is known.
    gate = holding();
    await expect.poll(() => gate?.waiting, { timeout: 30_000 }).toBe(1);
    await expect(main).toHaveAttribute("data-build", "running");
    // After the speech in progress, the narrator answers 1 more speech: the cue at the new
    // position. It holds each speech after it. So the sound starts only if the page needs no
    // other speech. The build asks for the next cue as soon as it has the sound of a cue, before
    // the page schedules that sound: that request is held, and it is not counted.
    allowance = { left: 1, ...holding() };
    // The start of the last chapter, in whole seconds, from its button.
    const last = main.locator(".chapters button").last();
    const [minutes = 0, seconds = 0] = ((await last.locator(".at").textContent()) ?? "").split(":").map(Number);
    const { at, to, max } = await page.evaluate(
      (start) => {
        const seek = document.querySelector<HTMLInputElement>(".seek");
        if (!seek) throw new Error("no seek bar");
        const end = Number(seek.max);
        const middle = (start + end) / 2;
        window.soundStarts.length = 0;
        const now = window.performance.now();
        seek.value = String(middle);
        seek.dispatchEvent(new Event("change", { bubbles: true }));
        return { at: now, to: middle, max: end };
      },
      minutes * 60 + seconds,
    );
    // The page posted the seek to the build worker before the narrator answers the speech in
    // progress.
    gate.release();
    gate = null;
    await expect
      .poll(() => page.evaluate(() => window.soundStarts.length), {
        message: "the sound starts after the speech in progress and 1 more speech",
        timeout: 30_000,
      })
      .toBeGreaterThan(0);
    const sound = await page.evaluate((seekAt) => (window.soundStarts[0]?.plays ?? Infinity) - seekAt, at);
    const speeches = 2 - allowance.left;
    const line = `A seek to second ${to.toFixed(1)} of ${max.toFixed(1)}: the sound starts ${String(Math.round(sound))} ms after the seek, after ${String(speeches)} speeches.`;
    console.log(line);
    test.info().annotations.push({ type: "seek to sound", description: line });
    expect(speeches).toBeLessThanOrEqual(2);
    // 2 speeches of 300 ms, the clocks and the drawing of the chapter: about 1 s in CI. The limit
    // is 3 s: a seek that waits for the narration of other cues takes much longer.
    expect(sound).toBeLessThan(3000);
    await expect(page.getByRole("alert")).toBeHidden();
  } finally {
    speakMs = 0;
    gate?.release();
    gate = null;
    allowance?.release();
    allowance = null;
  }
});

test("the loading indicator: none for a ready chapter; for a wait it shows, then goes when the sound starts", async () => {
  const main = page.locator("main");
  const busy = page.locator(".player .busy");
  const marked = main.locator('.chapters button[aria-busy="true"]');
  const chapters = main.locator(".chapters button");
  /** The start of chapter `index`, in seconds, from the clock on its button. */
  const start = async (index: number): Promise<number> => {
    const [minutes = 0, seconds = 0] = ((await chapters.nth(index).locator(".at").textContent()) ?? "")
      .split(":")
      .map(Number);
    return minutes * 60 + seconds;
  };
  try {
    await videos().filter({ hasText: VIDEO.title }).click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
    // Each text that the indicator shows, from now on.
    await page.evaluate(() => {
      const shown: string[] = [];
      window.busyShown = shown;
      const line = document.querySelector(".player .busy");
      if (!line) throw new Error("no loading indicator");
      new MutationObserver(() => {
        if (line.textContent !== "") shown.push(line.textContent ?? "");
      }).observe(line, { childList: true, characterData: true, subtree: true });
    });
    const shown = (): Promise<string[]> => page.evaluate(() => window.busyShown ?? []);
    // A chapter in the window is ready: it plays at once, and the indicator does not show.
    await chapters.nth(1).click();
    await page.waitForTimeout(1000);
    await expect(main).toHaveAttribute("data-playback", "playing");
    expect(await shown()).toEqual([]);
    // A pause and a play: no wait.
    await page.locator(".play").click();
    await page.locator(".play").click();
    await page.waitForTimeout(500);
    expect(await shown()).toEqual([]);

    // A seek to 0.5 s before the end of chapter 4, which is not drawn: playback needs the last cue
    // of chapter 4, then the drawing of chapter 5 and its first cue. The narrator holds every
    // speech, so the indicator shows.
    gate = holding();
    const at = (await start(5)) - 0.5;
    await page.evaluate((to) => {
      const seek = document.querySelector<HTMLInputElement>(".seek");
      if (!seek) throw new Error("no seek bar");
      seek.value = String(to);
      seek.dispatchEvent(new Event("change", { bubbles: true }));
    }, at);
    await expect(busy).toHaveText("Loading…");
    await expect(marked).toHaveCount(1);
    // The page draws no frame until the sound starts: the drawing of chapter 5 (it changes the
    // timeline) and the sound come between two frames, as with a fast narrator.
    await page.evaluate(() => {
      const frames = { paused: true, queue: [] as FrameRequestCallback[], real: window.requestAnimationFrame };
      window.heldFrames = frames;
      window.requestAnimationFrame = (callback) => {
        if (!frames.paused) return frames.real.call(window, callback);
        frames.queue.push(callback);
        return 0;
      };
      window.soundStarts.length = 0;
    });
    gate.release();
    gate = null;
    // Poll on a timer: the frames are paused.
    await page.waitForFunction(() => window.soundStarts.length > 0, null, { timeout: 30_000, polling: 50 });
    await page.evaluate(() => {
      const frames = window.heldFrames;
      if (!frames) throw new Error("the frames are not held");
      frames.paused = false;
      window.requestAnimationFrame = frames.real;
      for (const callback of frames.queue.splice(0)) window.requestAnimationFrame(callback);
    });
    // The sound plays: the indicator and the mark of the chapter go.
    await expect(busy).toBeEmpty();
    await expect(marked).toHaveCount(0);
    await expect(main).toHaveAttribute("data-playback", "playing");
  } finally {
    gate?.release();
    gate = null;
    await page.evaluate(() => {
      const frames = window.heldFrames;
      if (!frames?.paused) return;
      frames.paused = false;
      window.requestAnimationFrame = frames.real;
      for (const callback of frames.queue.splice(0)) window.requestAnimationFrame(callback);
    });
  }
});

/** The picture on the stage, if any: the canvas, when it shows a chapter. */
const picture = () => page.locator(".stage > canvas[data-index]:not([hidden])");

test("the page opens with the first video chosen and paused at 0:00, and builds it", async () => {
  // The site root: a test before this one chose a video, and the URL is now the video's.
  await page.goto("/");
  const main = page.locator("main");
  await expect(page.locator("nav ol button.on")).toHaveText("1. From Request to Video");
  await expect(main).toHaveAttribute("data-playback", "paused");
  await expect(page.locator("main button.play")).toBeEnabled();
  // The title card shows, with no click and no sound.
  await expect(picture()).toHaveCount(1, { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "paused");
  expect(await page.evaluate(() => window.fakeAudio.starts)).toBe(0);
  await page.locator("main button.play").click();
  await expect(main).toHaveAttribute("data-playback", "playing");
});

test("a click on another video acts at once: the highlight moves, the stage is empty, and it is starting", async () => {
  const main = page.locator("main");
  // A slow narrator: the new video waits for its first cue.
  gate = holding();
  await videos().filter({ hasText: VIDEO.title }).click();
  await expect(page.locator("nav ol button.on")).toHaveText(`${String(VIDEO.number)}. ${VIDEO.title}`);
  await expect(picture()).toHaveCount(0);
  await expect(main).toHaveAttribute("data-playback", "starting");
  gate.release();
  gate = null;
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(picture()).toHaveCount(1);
});

test("the time from a click on another video to its sound", async () => {
  const main = page.locator("main");
  await videos().first().click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The click comes when the build of this video is done. A build that runs can be in the middle
  // of the drawing of a chapter, which the worker cannot stop: the new video then waits for it
  // (up to 1.5 s for a chapter of this video). That wait changes from run to run, and this test
  // measures the click.
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  // In the page: from the click to "playing", after "starting".
  const ms = await page.evaluate(async (title) => {
    const button = [...document.querySelectorAll("nav ol button")].find((b) => b.textContent.includes(title));
    const shown = document.querySelector("main");
    if (!(button instanceof HTMLButtonElement) || !shown) throw new Error("the page has no such video");
    const start = window.performance.now();
    const played = new Promise<number>((resolve) => {
      let starting = false;
      const observer = new MutationObserver(() => {
        starting ||= shown.dataset["playback"] === "starting";
        if (!starting || shown.dataset["playback"] !== "playing") return;
        observer.disconnect();
        resolve(window.performance.now() - start);
      });
      observer.observe(shown, { attributes: true, attributeFilter: ["data-playback"] });
    });
    button.click();
    return played;
  }, VIDEO.title);
  console.log(`From a click on "${VIDEO.title}" to "playing": ${ms.toFixed(0)} ms`);
  test.info().annotations.push({ type: "click to sound", description: `${ms.toFixed(0)} ms` });
  // About 300 ms on a fast machine and less than 1 s in CI, with the fake narrator. The limit has
  // a margin for a slow CI machine: the zip, the bundle, the clocks and the drawing of the first
  // chapter. A click that waits for other work of the build takes longer.
  expect(ms).toBeLessThan(2_000);
});

test("a zip made by aula bundle opens with the file button, lazily loads esbuild, and plays MathTex to its end", async () => {
  // Opening a zip with m.MathTex exercises lazy esbuild-wasm loading and MathTex rendering.
  // MathJax may already be in siteRequests from an earlier video in this serial suite; cold load
  // without it is checked when the list first paints.
  expect(siteRequests.filter((p) => /esbuild/i.test(p))).toEqual([]);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a .zip file" }).click();
  await (await chooser).setFiles(ZIP);
  // The zip takes the place of the site's videos: its video is the only one. (The first load of
  // esbuild-wasm takes more than 5 s in Firefox.)
  await expect(page.locator("nav ol button.on")).toHaveText("Equity Formula", { timeout: 60_000 });
  await expect(videos()).toHaveCount(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".stage > canvas[data-index]")).toBeAttached();
  expect(siteRequests.some((p) => /esbuild.*\.wasm$/i.test(p))).toBe(true);
  expect(siteRequests.some((p) => /tex-mathjax/i.test(p))).toBe(true);
});

test("one click plays a video in the page while it narrates, stops where the narration is late, and plays to its end", async () => {
  // A slow narrator: the last paragraph of chapter 1 waits until the test releases it.
  const last = "So the gap between them is equity.";
  hold(last);
  // The zip goes straight to the file input: the test before this one opens the file button and
  // its chooser. In Firefox CI the chooser of a second click at times does not come, and the
  // test then waits until its timeout (#859; also before #852).
  await page.locator("nav .zip input[type=file]").setInputFiles(TWO_COLUMNS_ZIP);
  const main = page.locator("main");
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  // Playback starts before chapter 1 is narrated.
  await expect(page.locator(".stage > canvas[data-index]")).toHaveCount(1);
  await expect.poll(position, { timeout: 60_000 }).toBeGreaterThan(1);
  // It stops at the start of the late cue, with no special state.
  await expect
    .poll(
      async () => {
        const before = await position();
        await page.waitForTimeout(1_000);
        return (await position()) === before;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  await expect(main).toHaveAttribute("data-playback", "playing");
  const stopped = await position();
  expect(spoken).not.toContain(last);
  held?.release();
  // It continues once the cue has its sound.
  await expect.poll(position, { timeout: 30_000 }).toBeGreaterThan(stopped + 1);
  held = null;
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).toContain(last);
});

/** Plays the first video of the list from 0:00. A click on the video that is chosen already
 * plays it on from its position. Here the list is the short video of a zip (about 11 s), so a test
 * that went on from where the test before it paused could come to the end of the video before
 * its last click. */
const playFromTheStart = async (): Promise<void> => {
  await page.evaluate(() => {
    const bar = document.querySelector<HTMLInputElement>(".seek");
    if (!bar) throw new Error("no seek bar");
    bar.value = "0";
    bar.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await videos().first().click();
};

/** Plays the first video from 0:00, pauses it, hides the page (the system interrupts the audio), shows
 * it, and clicks play while the audio is still interrupted. When the interruption ends, the
 * clock must run again and the position must move on (#394). */
const playAfterTheBackground = async (mode: FakeAudio["mode"]): Promise<void> => {
  await page.evaluate((chosen) => {
    window.fakeAudio.mode = chosen;
    window.fakeAudio.resumesWhileInterrupted = 0;
  }, mode);
  await playFromTheStart();
  const main = page.locator("main");
  const play = page.locator("main button.play");
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "paused");
  const paused = await position();
  await page.evaluate(() => window.fakeAudio.hide());
  await page.evaluate(() => {
    window.fakeAudio.show();
  });
  await play.click();
  // The clock does not run during the interruption: the position stays until it ends.
  await expect(main).toHaveAttribute("data-playback", "playing");
  expect(await position()).toBe(paused);
  // Safari keeps resume() pending only when the click called it while interrupted.
  expect(await page.evaluate(() => window.fakeAudio.resumesWhileInterrupted)).toBeGreaterThan(0);
  await page.evaluate(() => {
    window.fakeAudio.end();
  });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(paused + 1);
  await expect(page.getByRole("alert")).toBeHidden();
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "paused");
};

test("after a pause and the background, play starts the sound again (resume() pending while interrupted)", async () => {
  await playAfterTheBackground("pending");
});

test("after a pause and the background, play starts the sound again (resume() rejected while interrupted)", async () => {
  await playAfterTheBackground("reject");
});

test("after a pause and the background, play starts the sound again (the end of the interruption sends no event)", async () => {
  await playAfterTheBackground("silent");
});

test("while playing, after the background, playback continues when the interruption ends (no click)", async () => {
  await page.evaluate(() => {
    window.fakeAudio.mode = "pending";
    window.fakeAudio.resumesWhileInterrupted = 0;
  });
  await playFromTheStart();
  const main = page.locator("main");
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
  // Tab away while it plays: the system interrupts the audio. No pause click.
  await page.evaluate(() => window.fakeAudio.hide());
  // The clock stopped (a browser stops it at once; here `suspend()` takes a moment): the position
  // of the next frame is the position until the interruption ends.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  const at = await position();
  await page.evaluate(() => {
    window.fakeAudio.show();
  });
  await expect(main).toHaveAttribute("data-playback", "playing");
  // The player asked to resume while interrupted, and the position stays until the clock runs.
  expect(await page.evaluate(() => window.fakeAudio.resumesWhileInterrupted)).toBeGreaterThan(0);
  expect(await position()).toBe(at);
  await page.evaluate(() => {
    window.fakeAudio.end();
  });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(at + 1);
  await expect(page.getByRole("alert")).toBeHidden();
});

test("an error in the narrator worker stops the app with the error screen", async () => {
  failure = "the GPU device was lost";
  await page.reload();
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 30_000 });
  await expect(screen).toContainText("the narrator stopped: the GPU device was lost");
  await expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
  // The error screen is the whole page: no player, no list.
  await expect(page.locator("main")).toHaveCount(0);
  await expect(page.locator("nav")).toHaveCount(0);
  // The splash goes with the page it covered.
  await expect(page.locator("#splash")).toHaveCount(0);
  failure = null;
});

test("an error thrown in a build step stops the app with the error screen and its place", async ({ browser }) => {
  // A page of its own, where the build worker cannot ask the narrator for a cue: it posts each
  // request on a port. So the narrator speaks no cue. The narrator starts when the page opens:
  // here its worker is a fake that does nothing, so that CI downloads no model.
  await using other = await newHostedPage(browser);
  await fakeNarrator(other, idleNarrators);
  // The first two workers of the pool lose `postMessage` on their ports: the build's worker is one
  // of them (the render task uses no port).
  const changed: Promise<unknown>[] = [];
  other.on("worker", (worker) => {
    // The first two: the build and the render. A later worker (a cue) may start while the page
    // closes.
    if (changed.length === 2 || !/\/assets\/[\da-f]{8}\/pool-worker\.js$/.test(worker.url())) return;
    changed.push(
      worker.evaluate(() => {
        Object.defineProperty(MessagePort.prototype, "postMessage", { value: undefined });
      }),
    );
  });
  // The engine (the .wasm file) waits until the test changes the build worker: the build asks for
  // no cue before it.
  const engine = Promise.withResolvers<void>();
  await other.route("**/*.wasm", async (route) => {
    await engine.promise;
    await route.continue();
  });
  await other.goto("/");
  // With no `postMessage` on the ports, the build's code throws. The page builds the first
  // video when it opens: its first cue throws, with no click.
  // The build and the render start when the page opens.
  await expect.poll(() => changed.length, { timeout: 60_000 }).toBe(2);
  await Promise.all(changed);
  engine.resolve();
  const screen = other.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 60_000 });
  await expect(screen).toContainText(/postMessage is not a function/);
  await expect(screen.locator(".place")).toHaveText(/^at \S+:\d+:\d+$/);
  await expect(screen.locator(".stack")).toContainText(/assets\/\S+\.js:\d+:\d+/);
  await expect(other.locator("main")).toHaveCount(0);
  // The button loads the page again: the app is back.
  await screen.getByRole("button", { name: "Reload" }).click();
  await expect(other.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO.title })).toBeVisible();
});

test("a sound that does not start stops the app with the error screen", async () => {
  // The app stopped in the test before: load the page again and play the first video.
  await page.reload();
  await videos().first().click();
  const main = page.locator("main");
  const play = page.locator("main button.play");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.evaluate(async () => {
    window.fakeAudio.failure = "the audio device is gone";
    await window.fakeAudio.suspend();
  });
  await play.click();
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.");
  await expect(screen).toContainText("The sound could not start: the audio device is gone");
  await expect(page.locator("main")).toHaveCount(0);
});

test("a page opened with a src parameter downloads nothing from it and shows the site", async () => {
  // aula once opened the zip at the URL of a `src` parameter (#905): the page now does not read it.
  const asked: string[] = [];
  const listen = (request: Request): void => {
    // The path of the request: the page's own URL has the zip's URL only in its query.
    if (new URL(request.url()).pathname.includes("linked")) asked.push(request.url());
  };
  page.on("request", listen);
  await page.goto("/?src=linked/equity-formula.zip");
  await expect(videos()).toHaveText([
    "1. From Request to Video",
    "2. From Chapter Module to Video",
    "3. Inside the Rust Engine",
  ]);
  await expect(page.locator("nav ol button.on")).toHaveText("1. From Request to Video");
  // The first video builds: its title card shows.
  await expect(picture()).toHaveCount(1, { timeout: 60_000 });
  page.off("request", listen);
  expect(asked).toEqual([]);
  await expect(page.locator("nav button", { hasText: "Open the video from" })).toHaveCount(0);
  await expect(page.getByRole("alert")).toBeHidden();
});

// After a deploy, a browser can have an old index.html in its cache (GitHub Pages lets it keep a
// file for 10 minutes), which names the files of the old build (#504). The inline script of the
// page gets the page again from the server and loads it again one time when the new page names
// another entry script. The tests answer the document requests with a changed index.html: the
// script's own fetch is not a document request, so it gets the real file.

const DIST = PROJECTS_SITE;

/** The built index.html. */
const builtPage = (): string => readFileSync(join(DIST, "index.html"), "utf8");

/** The build's id: the folder of the entry chunks in `assets/`. */
function buildId(): string {
  const id = /src="\.\/assets\/([\da-f]{8})\/index\.js"/.exec(builtPage())?.[1];
  if (id === undefined) throw new Error("index.html has no entry script in assets/<id>/");
  return id;
}

/** index.html as an old build made it: its entry script is a file that is not on the server. */
const oldPage = (): string => builtPage().replace(`./assets/${buildId()}/index.js`, "./assets/0ld0b11d/index.js");

/** A new page with an idle narrator. It counts its document requests, and the answers to the
 * inline script's fetch of the page (`checks`). */
async function countingPage(browser: Browser): Promise<{ other: Page; documents: Request[]; checks: string[] }> {
  const other = await newHostedPage(browser);
  await fakeNarrator(other, idleNarrators);
  const documents: Request[] = [];
  const checks: string[] = [];
  other.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(request);
  });
  other.on("requestfinished", (request) => {
    if (request.resourceType() === "fetch" && new URL(request.url()).pathname === "/") checks.push(request.url());
  });
  return { other, documents, checks };
}

test("an old page from the cache loads the page again one time", async ({ browser }) => {
  const { other, documents } = await countingPage(browser);
  await using opened = other;
  let answered = false;
  await other.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document" || answered) return route.fallback();
    answered = true;
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: oldPage() });
  });
  await other.goto("/");
  await expect(other.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO.title })).toBeVisible();
  expect(documents).toHaveLength(2);
});

test("an old page that stays old does not load again and again", async ({ browser }) => {
  const { other, documents, checks } = await countingPage(browser);
  await using opened = other;
  await other.route("**/*", async (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ contentType: "text/html; charset=utf-8", body: oldPage() })
      : route.fallback(),
  );
  await other.goto("/");
  // The check of the second load finds the old page again, and the flag stops a reload.
  await expect.poll(() => checks.length).toBe(2);
  await other.waitForTimeout(1_000);
  expect(documents).toHaveLength(2);
});

test("a current page does not load again", async ({ browser }) => {
  const { other, documents, checks } = await countingPage(browser);
  await using opened = other;
  await other.goto("/");
  await expect.poll(() => checks.length).toBe(1);
  await expect(other.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO.title })).toBeVisible();
  await other.waitForTimeout(1_000);
  expect(documents).toHaveLength(1);
});

test("index.html is the only file with a fixed name: the entry chunks are in the build's folder", async ({
  browser,
}) => {
  const id = buildId();
  const assets = join(DIST, "assets");
  for (const entry of [
    "index",
    "pool-worker",
    "pool-worker-main",
    "build-task",
    "render-task",
    "cue-task",
    "aula",
    "aula-method",
  ])
    expect(existsSync(join(assets, id, `${entry}.js`)), entry).toBe(true);
  // In assets/, the build's folder and files with a hash in their names.
  for (const name of readdirSync(assets)) expect(name === id || /-[\w-]{8}\.\w+$/.test(name), name).toBe(true);
  for (const entry of ["pool-worker.js", "build-task.js", "aula.js", "aula-method.js"])
    expect(existsSync(join(assets, entry)), entry).toBe(false);
  // The page starts the workers of its pool from the build's folder.
  await using other = await newHostedPage(browser);
  await fakeNarrator(other, idleNarrators);
  const started = other.waitForEvent("worker", (worker) => worker.url().includes("/pool-worker.js"));
  await other.goto("/");
  expect(new URL((await started).url()).pathname).toBe(`/assets/${id}/pool-worker.js`);
});

test("the sidebar renders from bundle.json before WASM loads, the cue workers wait for loadProjects, and zero esbuild requests occur", async ({
  browser,
}) => {
  await using other = await newHostedPage(browser);
  // The real narrator: the workers of the pool, by name.
  await other.addInitScript(() => {
    const names: string[] = [];
    window.workerUrls = names;
    Object.defineProperty(window, "Worker", {
      value: new Proxy(Worker, {
        construct: (real, args: [URL | string, WorkerOptions?]) => {
          names.push(args[1]?.name ?? "");
          return Reflect.construct(real, args);
        },
      }),
    });
  });
  const requests: string[] = [];
  other.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  // Hold every .wasm request (aula.core5.wasm): the sidebar must still populate from bundle.json,
  // and no worker of the cues may start until loadBuiltProjects() finishes: only the build and the
  // render run.
  const wasmGate = holding();
  await other.route("**/*.wasm", async (route) => {
    await wasmGate.released;
    await route.continue();
  });
  await other.goto("/");
  const list = other.getByRole("list", { name: "Videos" }).getByRole("button");
  await expect(list).toHaveText([
    "1. From Request to Video",
    "2. From Chapter Module to Video",
    "3. Inside the Rust Engine",
  ]);
  await expect(other.getByRole("navigation").getByRole("status")).toBeHidden();
  // The splash tells the same: the list is here, the engine is not.
  await expect(other.locator('#splash li[data-stage="videos"] .splash-detail')).toHaveText("3 videos");
  await expect(other.locator('#splash li[data-stage="engine"] .splash-detail')).toHaveText("Loading the engine…");
  await expect(other.locator("#splash .splash-status")).toHaveText("Loading the engine…");
  const before = await other.evaluate(() => window.workerUrls ?? []);
  expect(before).toEqual(["aula-pool", "aula-pool"]);
  // While the engine WASM is held, chapter code has not run: no MathJax yet (#626). After the
  // engine loads, the first video is chosen paused and its build may await loadTex.
  expect(requests.filter((p) => /tex-mathjax|mathjax/i.test(p))).toEqual([]);

  wasmGate.release();
  // The first cue of the build starts a third worker.
  await expect.poll(() => other.evaluate(() => (window.workerUrls ?? []).length), { timeout: 60_000 }).toBe(3);
  expect(requests.filter((p) => p === "/bundle.json")).toHaveLength(1);
  expect(requests.filter((p) => /esbuild/i.test(p))).toEqual([]);
  expect(requests.filter((p) => p.endsWith(".ts"))).toEqual([]);
  expect(requests.filter((p) => p.startsWith("/tree/"))).toEqual([]);
});

test("the voice download starts from the HTML, before the scripts and the engine, and happens once", async ({
  browser,
}) => {
  await using other = await newHostedPage(browser);
  await fakeNarrator(other, idleNarrators);
  const weights: string[] = [];
  other.on("request", (request) => {
    if (request.url() === HOSTED_WEIGHTS) weights.push(request.url());
  });
  // Held: the entry script and the wasm files. Only the inline script of the HTML can ask.
  const scripts = holding();
  await other.route("**/assets/**/*.js", async (route) => {
    await scripts.released;
    await route.continue();
  });
  const wasm = holding();
  await other.route("**/*.wasm", async (route) => {
    await wasm.released;
    await route.continue();
  });
  await other.goto("/", { waitUntil: "commit" });
  await expect.poll(() => weights.length, { timeout: 30_000 }).toBe(1);
  await expect(other.locator('#splash li[data-stage="app"]')).not.toHaveAttribute("data-mode", "done");
  // The page's script reads the request in flight: the splash shows the download while the engine
  // has not loaded.
  scripts.release();
  await expect(other.locator('#splash li[data-stage="engine"] .splash-detail')).toHaveText("Loading the engine…");
  await expect(other.locator('#splash li[data-stage="voice"] .splash-detail')).toHaveText(/^Downloaded$|^Downloading/, {
    timeout: 60_000,
  });
  wasm.release();
  await expect(other.locator('#splash li[data-stage="engine"] .splash-detail')).toHaveText("Ready", {
    timeout: 60_000,
  });
  // The narrator worker starts now, and does not ask for the file again.
  await expect(other.locator('#splash li[data-stage="voice"] .splash-detail')).toHaveText("Downloaded");
  expect(weights).toHaveLength(1);
});

test("the sidebar shows a loading status while bundle.json is in flight and hides it once videos render", async ({
  browser,
}) => {
  await using other = await newHostedPage(browser);
  await fakeNarrator(other, idleNarrators);
  const bundleGate = holding();
  await other.route("**/bundle.json", async (route) => {
    await bundleGate.released;
    await route.continue();
  });
  await other.goto("/");
  await expect(other.getByRole("navigation").getByRole("status")).toHaveText("Loading videos…");
  await expect(other.getByText("No videos yet.")).toBeHidden();
  bundleGate.release();
  await expect(other.getByRole("list", { name: "Videos" }).getByRole("button")).toHaveCount(3);
  await expect(other.getByRole("navigation").getByRole("status")).toBeHidden();
});

/** The splash's line of each row, as `label: detail`. */
const splashRows = (target: Page): Promise<string[]> =>
  target.locator("#splash li").evaluateAll((items) => items.map((item) => item.textContent ?? ""));

test("the splash paints from index.html before any script, and goes when the first picture shows", async () => {
  const scripts = holding();
  await page.route("**/assets/**/*.js", async (route) => {
    await scripts.released;
    await route.continue();
  });
  const wasm = holding();
  await page.route("**/*.wasm", async (route) => {
    await wasm.released;
    await route.continue();
  });
  await page.reload({ waitUntil: "commit" });
  const splash = page.locator("#splash");
  // No script has run: the HTML alone shows the splash, over the whole window, with its rows.
  await expect(splash).toBeVisible();
  await expect(page.locator("#splash .splash-status")).toHaveText("Loading aula…");
  expect(await splashRows(page)).toEqual(["AppLoading…", "EngineWaiting", "VideosWaiting", "VoiceWaiting"]);
  const viewport = page.viewportSize();
  expect(await splash.boundingBox()).toMatchObject({ x: 0, y: 0, ...viewport });
  await expect(page.locator("main")).toHaveCount(0);

  // The script runs, and the engine's wasm is in flight: each stage says what it waits for.
  scripts.release();
  await expect(page.locator("#splash .splash-status")).toHaveText("Loading the engine…");
  await expect(page.locator('#splash li[data-stage="app"]')).toHaveAttribute("data-mode", "done");
  await expect(page.locator('#splash li[data-stage="engine"] .splash-detail')).toHaveText("Loading the engine…");
  await expect(page.locator('#splash li[data-stage="videos"] .splash-detail')).toHaveText("3 videos");
  // The page behind the splash is laid out already: nothing moves when the splash goes.
  const nav = page.locator("nav");
  const before = await nav.boundingBox();
  expect(before).not.toBeNull();
  await expect(splash).not.toHaveAttribute("data-state", "done");

  wasm.release();
  await expect(picture()).toHaveCount(1, { timeout: 60_000 });
  await expect(splash).toHaveAttribute("data-state", "done");
  await expect(splash).toBeHidden();
  expect(await nav.boundingBox()).toEqual(before);
  await page.unroute("**/assets/**/*.js");
  await page.unroute("**/*.wasm");
});

test("a script that does not load: the splash says so, with no page behind it", async ({ browser }) => {
  await using other = await newHostedPage(browser);
  await other.route("**/assets/**/*.js", (route) => route.abort());
  await other.goto("/");
  await expect(other.locator("#splash")).toBeVisible();
  await expect(other.locator("#splash .splash-status")).toHaveText("The app did not load. Reload the page.");
  await expect(other.locator("#splash")).toHaveAttribute("data-failed", "");
});
