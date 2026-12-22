import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Page, Request, Route } from "@playwright/test";

import { ASSET_CACHE } from "../../aula-player/src/asset-cache.ts";
import { chaptersTab, videosTab, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { CATALOG, isSiteWeights } from "../hosts.ts";
import { PAGES_SITE } from "../sites.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator, narratorSwap } from "../narrator-swap.ts";
import { indicatorOnStage } from "../on-stage.ts";
import { press } from "../controls.ts";

const STEMS = CATALOG.tracks.find((track) => track.id === "major-125")?.instruments.length ?? 0;

// The pages fixture site (`aula build` in fixtures/pages, see sites.ts), served as static files.
// The page lists the fixture videos of `fixtures/pages/` from the prebuilt site list
// (`site-<hash>.json`) that the command wrote, and opens one: it narrates and plays it.
// The page
// narrates with aula-voice. The test puts a fake in place of the narrator worker: CI downloads no model. It answers each speech with silence and even word
// times, or with an error that stops the app. It answers each clock (`time`) at once, with the
// length and the word times of the speech: the clock of a fake is the clock of its speech.
declare global {
  interface Window {
    /** The fake narrator of the tests: the time of each of the words of a cue and the number of
     * silent samples, or the error of a failed speech. */
    fakeNarrator(words: string[]): Promise<{ words: number[]; samples: number } | { error: string }>;
    /** The page's audio, as a browser stops it in the background. */
    fakeAudio: FakeAudio;
    /** The time (`window.performance.now()`) of each speech request to the fake narrator, and of each
     * answer. */
    speakTimes: { asked: number[]; answered: number[] };
    /** Each start of the sound of the page: the time (`performance.now()`) when the page hears
     * of it, and when it starts to play. */
    soundStarts: { scheduled: number; plays: number }[];
    /** Each segment of the clock of the player's worklet: from audio time `time` of `context`,
     * the position is `at`, moving `speed` video seconds in each second, or stopped. The page
     * gets them on the port of the node, with no animation frame in between. */
    soundSegments: { at: number; time: number; moving: boolean; speed: number; context: BaseAudioContext }[];
    /** The names of the workers that a test page made. */
    workerUrls?: string[] | null | undefined;
  }
}

/** The controls of the page's audio contexts. The test hides and shows the page. While the page
 * is hidden, the system interrupts each context: its state is "interrupted". While a context is
 * interrupted, `resume()` stays pending until the context runs (WebKit, `mode` "pending") or
 * rejects (Chromium, `mode` "reject"). The interruption ends when the test calls `end`. Then the
 * context runs again, and a pending `resume()` resolves. In `mode` "silent", `resume()` rejects
 * while interrupted, and the end of the interruption sends no `statechange` and leaves the
 * context "suspended": the page must see the change itself and start it (WebKit, #862).
 *
 * The fake changes only the state that the page reads. It does not stop the real context with
 * `suspend()`: in the WebKit of CI (Linux, GStreamer), a real `resume()` after a real `suspend()`
 * sometimes leaves the context "running" with a clock that does not move, or stops the page. The
 * player pauses its sound while the state is not "running", so the position does not move while
 * the real clock runs. */
interface FakeAudio {
  mode: "pending" | "reject" | "silent";
  /** While set, `resume()` rejects with this message: the browser does not start the sound. */
  failure: string | null | undefined;
  /** The count of the starts of the sound, and of the audio sources that the page started. */
  starts: number;
  /** The count of `resume()` calls made while a context was interrupted (Safari needs these). */
  resumesWhileInterrupted: number;
  hide(): void;
  show(): void;
  /** Ends the interruption of each context. */
  end(): void;
  /** Suspends each context, with no interruption. */
  suspend(): Promise<void>;
}

test.describe.configure({ mode: "serial" });

let page: Page;
/** Request pathnames observed on the main `page`. */
const siteRequests: string[] = [];

/** The texts the page asked the fake narrator to speak: the words of each cue, joined with one
 * space. */
const spoken: string[] = [];

/** While set, the fake narrator holds every text until the test releases it. `waiting` counts
 * the texts that it holds. */
let gate: { released: Promise<void>; release: () => void; waiting: number } | null | undefined = null;
const holding = (): { released: Promise<void>; release: () => void; waiting: number } => {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { released: promise, release: resolve, waiting: 0 };
};

/** While set, the fake narrator answers `left` more texts, and holds each text after them until
 * the test releases it. A text that it holds already does not count. */
let allowance: { left: number; released: Promise<void>; release: () => void } | null | undefined = null;

/** While set, the allowance counts only from the text with this cue: every text before it is a
 * speech of the video before the click, answered at once and not counted. The first text of the
 * new video is its title, and the build posts no speech of the new video before it: the old
 * build stops (its halt) before the new one starts, and the port posts the speeches in order. */
let allowanceFrom: string | null | undefined = null;

/** While set, the fake narrator fails each speech with this error. */
let failure: string | null | undefined = null;

/** Milliseconds that the fake narrator takes for each speech. */
let speakMs = 0;

/** The count of chapters of each fixture video of `fixtures/pages/`, as its rows show it. */
const CHAPTERS = {
  "a-long-music-video": "5 chapters",
  "a-second-music-video": "4 chapters",
  "a-late-video": "3 chapters",
};

/** The second fixture video of `fixtures/pages/`. */
const VIDEO = { name: "a-second-music-video", title: "A Second Music Video", number: 2 };

/** The long fixture video of `fixtures/pages/`, with a long last chapter (about 1 minute). */
const SEEK_VIDEO = "A Long Music Video";

/** A fixture video of `fixtures/pages/` that no test before the test of a late narrator builds. */
const LATE_VIDEO = "A Late Video Arrives Slowly";

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("request", (request) => {
    siteRequests.push(new URL(request.url()).pathname);
  });
  await page.exposeFunction("fakeNarrator", async (given: string[]) => {
    const text = given.join(" ");
    // The first text of a video is its title cue, with the period of its sentence.
    if (allowance && (allowanceFrom == null || text === allowanceFrom || text.startsWith(`${allowanceFrom}.`))) {
      allowanceFrom = null;
      if (allowance.left > 0) allowance.left--;
      else await allowance.released;
    }
    if (gate) {
      gate.waiting++;
      await gate.released;
    }
    if (failure != null) return { error: failure };
    if (speakMs > 0) await new Promise((resolve) => setTimeout(resolve, speakMs));
    spoken.push(text);
    const words = given.map((_, i) => Math.round(24_000 * 0.3 * i));
    return { words, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await page.addInitScript(narratorSwap);
  await page.addInitScript(() => {
    // The narrator is a fake that calls `fakeNarrator` (narrator-swap.ts); the build is real. The
    // fake gets the port of the build: the requests come on it, and the fake posts its answers
    // there.
    class FakeNarrator extends EventTarget {
      port: MessagePort | null | undefined = null;
      /** The messages before the port. */
      early: unknown[] = [];
      post(data: unknown, transfer: Transferable[]): void {
        if (this.port) this.port.postMessage(data, transfer);
        else this.early.push(data);
      }
      postMessage({ port }: { port?: MessagePort | null | undefined }): void {
        // The page's second message is the weight file: the fake needs no model.
        if (!port) return;
        this.port = port;
        port.addEventListener("message", (event: MessageEvent<{ id: number; words: string[] }>) => {
          this.speak(event.data);
        });
        port.start();
        for (const data of this.early.splice(0)) port.postMessage(data);
      }
      speak({ id, words }: { id: number; words: string[] }): void {
        window.speakTimes.asked.push(window.performance.now());
        void window.fakeNarrator(words).then((answer) => {
          window.speakTimes.answered.push(window.performance.now());
          if ("error" in answer) {
            this.post({ kind: "error", message: answer.error, stack: "" }, []);
            return;
          }
          const samples = new Float32Array(answer.samples);
          this.post(
            {
              kind: "speech",
              id,
              samples,
              sampleRate: 24_000,
              words: Uint32Array.from(answer.words),
              sentences: undefined,
            },
            [samples.buffer],
          );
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
    window.soundSegments = [];
    // Each start of the sound: a segment of the clock of the player's worklet where the position
    // moves, from audio time `time`. Every segment goes to `soundSegments`: a stopped one holds
    // the position where the sound holds.
    class Watched extends AudioWorkletNode {
      constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions | null | undefined) {
        super(context, name, options == null ? undefined : options);
        if (name !== "aula-player") return;
        this.port.addEventListener(
          "message",
          (
            event: MessageEvent<{
              kind: string;
              moving?: boolean | null | undefined;
              time: number;
              at?: number | null | undefined;
              speed?: number | null | undefined;
            }>,
          ) => {
            if (event.data.kind !== "segment") return;
            window.soundSegments.push({
              at: event.data.at ?? 0,
              time: event.data.time,
              moving: event.data.moving ?? false,
              speed: event.data.speed ?? 1,
              context,
            });
            if (!event.data.moving) return;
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
      /** True after a silent end of the interruption, until the page calls `resume()`. */
      stopped = false;
      constructor(options?: AudioContextOptions | null | undefined) {
        super(options == null ? undefined : options);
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
        if (refused != null) return Promise.reject(new DOMException(refused, "NotAllowedError"));
        if (this.interrupted) window.fakeAudio.resumesWhileInterrupted++;
        if (this.stopped) {
          this.stopped = false;
          this.dispatchEvent(new Event("statechange"));
          return Promise.resolve();
        }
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
    // The state is "interrupted" while the context is interrupted, and "suspended" after a silent
    // end of the interruption.
    Object.defineProperty(Interruptible.prototype, "state", {
      get(this: Interruptible): unknown {
        if (this.interrupted) return "interrupted";
        if (this.stopped) return "suspended";
        return Reflect.get(BaseAudioContext.prototype, "state", this);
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
      hide: () => {
        hidden = true;
        document.dispatchEvent(new Event("visibilitychange"));
        for (const context of contexts) {
          context.interrupted = true;
          context.dispatchEvent(new Event("statechange"));
        }
      },
      show: () => {
        hidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
      },
      end: () => {
        for (const context of contexts) {
          if (!context.interrupted) continue;
          // Match Safari: ending the interruption lets the click's pending resume finish, and
          // the context runs. In "silent" mode it stays suspended, with no event.
          context.interrupted = false;
          if (window.fakeAudio.mode === "silent") context.stopped = true;
          else context.dispatchEvent(new Event("statechange"));
        }
      },
      suspend: async () => {
        for (const context of contexts) await context.suspend();
      },
    };
  });
  await page.goto("/a-long-music-video/");
});

test.afterAll(async () => {
  await page.close();
});

/** The list of videos that the series button opens. */
const videos = () => page.getByRole("list", { name: "Videos" }).getByRole("button");

/** The fixture videos of `fixtures/pages/`, in the order of `videos` in its index.ts: the name of each
 * button (its number and its title), its id, and its count of chapters, which shows under its
 * title (#1642). */
const LISTED = [
  { name: "1. A Long Music Video", id: "a-long-music-video", chapters: CHAPTERS["a-long-music-video"] },
  { name: "2. A Second Music Video", id: "a-second-music-video", chapters: CHAPTERS["a-second-music-video"] },
  { name: "3. A Late Video Arrives Slowly", id: "a-late-video", chapters: CHAPTERS["a-late-video"] },
];

/** The list shows the fixture videos in the order of the code, each with its count of chapters. */
const expectListed = async () => {
  await videosTab(page);
  await expect(page.locator(".playlist .series-name")).toHaveText("Pages fixtures");
  await expect(videos()).toHaveCount(LISTED.length);
  for (const [index, { name, chapters }] of LISTED.entries()) {
    await expect(videos().nth(index)).toHaveAccessibleName(name);
    await expect(videos().nth(index)).toHaveAccessibleDescription(chapters);
    await expect(videos().nth(index).locator(".chapters-count")).toHaveText(chapters);
  }
};

test("the page lists the fixture videos; one click narrates a video and plays it without loading esbuild", async () => {
  await test.step("the page lists the fixture videos in the order of videos in fixtures/pages/index.ts, with numbers and their counts of chapters", async () => {
    await expectListed();
    // Cold visit: the list needs no esbuild. (The page builds the first video when the engine
    // loads, and its chapters may load MathJax then: the test of the sidebar before the engine
    // checks that the list needs no MathJax (#626), with the engine held.)
    expect(siteRequests.filter((p) => /esbuild/i.test(p))).toEqual([]);
  });
  await videosTab(page);
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await videos().filter({ hasText: VIDEO.title }).click();
  // The video is the same entry of the list, highlighted: it shows one time.
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await expect(page.locator("nav ol button[aria-current=true]")).toHaveAccessibleName(
    `${String(VIDEO.number)}. ${VIDEO.title}`,
  );
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).not.toEqual([]);
  expect(siteRequests.some((p) => /^\/site-[0-9a-f]+\.json$/.test(p))).toBe(true);
  expect(siteRequests).not.toContain("/site.json");
  expect(siteRequests.filter((p) => /esbuild/i.test(p))).toEqual([]);
  expect(siteRequests.filter((p) => p.endsWith(".ts"))).toEqual([]);
  expect(siteRequests.filter((p) => p.startsWith("/tree/"))).toEqual([]);
});

test("a seek into a chapter that is not drawn: its sound starts after the speeches of that chapter", async () => {
  // A narrator that takes 150 ms for each speech. The page has at most 2 speeches in work (the
  // narrator workers, #1517), so the 17 speeches of the last chapter take about 9 rounds: about 1.4 s.
  speakMs = 150;
  try {
    await page.evaluate(() => {
      window.soundStarts.length = 0;
    });
    // The narrator answers the first speech (the title), and holds the next ones: the build fills
    // its window fast, so it must not be done before the seek.
    allowance = { left: 1, ...holding() };
    await videosTab(page);
    await videos().filter({ hasText: SEEK_VIDEO }).click();
    const main = page.locator("main");
    await expect(page.locator("nav ol button[aria-current=true]")).toContainText(SEEK_VIDEO, { timeout: 60_000 });
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    // The title plays: its sound started.
    await waitForPage(page, () => window.soundStarts.length > 0, null, { timeout: 60_000 });
    // The seek comes while the build waits for a speech: the narrator holds the next speeches. So
    // the build is not done at the seek.
    gate = holding();
    const first = allowance;
    allowance = null;
    first.release();
    await expect.poll(() => gate?.waiting ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(main).toHaveAttribute("data-build", "running");
    // The start of the last chapter, in whole seconds, from its button.
    await chaptersTab(page);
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
    // The page posted the seek to the build worker before the narrator answers the speeches in
    // progress.
    gate.release();
    gate = null;
    await expect
      .poll(() => page.evaluate(() => window.soundStarts.length), {
        message: "the sound starts after the speeches of the chapter",
        timeout: 30_000,
      })
      .toBeGreaterThan(0);
    const { sound, speeches } = await page.evaluate((seekAt) => {
      const { scheduled, plays } = window.soundStarts[0] ?? { scheduled: Infinity, plays: Infinity };
      // The speeches that the narrator got from the seek until the page scheduled the sound.
      const asked = window.speakTimes.asked.filter((t) => t >= seekAt && t <= scheduled);
      return { sound: plays - seekAt, speeches: asked.length };
    }, at);
    const line = `A seek to second ${to.toFixed(1)} of ${max.toFixed(1)}: the sound starts ${String(Math.round(sound))} ms after the seek, after ${String(speeches)} speeches.`;
    console.log(line);
    test.info().annotations.push({ type: "seek to sound", description: line });
    // The last chapter has 17 speeches; a seek that waits for the narration of the other chapters
    // (52 more speeches) asks for them before the sound.
    expect(speeches).toBeLessThanOrEqual(17);
    await expect(page.getByRole("alert")).toBeHidden();
    // A click on another video while the narrator holds each speech: the player waits, and the
    // loading indicator shows inside the stage (#992). This step has no time limit.
    gate = holding();
    await videosTab(page);
    await videos().filter({ hasText: VIDEO.title }).click();
    await expect(page.locator("main .player .busy")).toHaveText(/…/, { timeout: 30_000 });
    await indicatorOnStage(page);
  } finally {
    speakMs = 0;
    allowance?.release();
    allowance = null;
    gate?.release();
    gate = null;
  }
});

/** The picture on the stage, if any: the canvas, when it shows a chapter. */
const picture = () => page.locator(".stage > canvas[data-index]:not([hidden])");

test("the player of a video opens with it chosen and paused at 0:00, and builds it", async () => {
  // The URL of the first video: a test before this one chose another video.
  await page.goto("/a-long-music-video/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "paused");
  await expect(page.locator("main button.play")).toBeEnabled();
  // The title card shows, with no click and no sound.
  await expect(picture()).toHaveCount(1, { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "paused");
  expect(await page.evaluate(() => window.fakeAudio.starts)).toBe(0);
  // The first video is the chosen one (the series button shows the list).
  await videosTab(page);
  await expect(page.locator("nav ol button[aria-current=true]")).toHaveAccessibleName("1. A Long Music Video");
  await press(page.locator("main button.play"));
  await expect(main).toHaveAttribute("data-playback", "playing");
});

/** Whether a request of the page, a worker's included, asks for a stem of a music bed. */
const isStem = (url: URL): boolean => url.pathname.endsWith(".wav");

test("a click on another video starts its sound without waiting for the rest of its build, and its stems load at the same time", async () => {
  const main = page.locator("main");
  await videosTab(page);
  await videos().first().click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The click comes when the build of this video is done. A build that runs can be in the middle
  // of the drawing of a chapter, which the worker cannot stop: the new video then waits for it
  // (up to 1.5 s for a chapter of this video). That wait changes from run to run, and this test
  // measures the click.
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  // This test held the two waits apart with the wall clock, from the click to "playing", which a
  // busy shared machine broke with no fault in the page (#1484). It holds the waits themselves
  // instead, and reads the order from the page's own state (`data-playback`, `data-build`,
  // `soundStarts`), the trace the tests above already read:
  //
  // - The stems of the new video's music load at the same time (aula-player build/stems.ts, asks for
  //   all of them at once), and the player does not sound before they are loaded. The route below
  //   holds each stem answer until the test releases it, so reaching every stem while none is
  //   answered proves they overlap: asked one after the other, the count would stay at the first
  //   stem until the release. The kept copies go first from the asset cache (asset-cache.ts),
  //   or the click would read them there and ask for nothing. Where the cache holds none — on
  //   WebKit in this file's sequence it is present but empty at this point, though the stems
  //   still come from the network — the eviction deletes nothing and the route below is the
  //   proof on its own; the count kept is logged, never asserted.
  //   The page keeps the stems that it decoded (#1101), but since the load of the page above it has
  //   decoded only the bed of the first video, which has no take of this video's bed.
  // - The sound does not wait for the rest of the build. The fake narrator answers the first 3
  //   speeches of this video (its title and the first speeches after it fill the buffer playback
  //   starts with) and holds each speech after them, so the build cannot be done while the gate
  //   is shut. The first sound must start, with `data-build` still `running`, before the test
  //   releases a held speech: a click that waited for the whole build would not sound at all.
  //
  // The waits are in-page checks and held promises, as in `playFromTheStart()` below: the limit
  // of the test is their only guard, and no duration decides the result.
  const kept = await page.evaluate(async (name) => {
    const cache = await caches.open(name);
    const wavs = (await cache.keys()).filter((key) => key.url.endsWith(".wav"));
    await Promise.all(wavs.map(async (key) => cache.delete(key)));
    return { gone: wavs.length, left: (await cache.keys()).filter((key) => key.url.endsWith(".wav")).length };
  }, ASSET_CACHE);
  expect(kept.left).toBe(0);
  const askedStems: string[] = [];
  const allAsked = holding();
  const stemsHeld = holding();
  const holdStem = async (route: Route): Promise<void> => {
    askedStems.push(route.request().url());
    if (askedStems.length === STEMS) allAsked.release();
    await stemsHeld.released;
    await route.fallback();
  };
  await page.route(isStem, holdStem);
  allowance = { left: 3, ...holding() };
  allowanceFrom = VIDEO.title;
  try {
    const soundsBefore = await page.evaluate(() => window.soundStarts.length);
    await videos().filter({ hasText: VIDEO.title }).click();
    // Every stem is asked for while no answer has gone out: the gate above releases none.
    await allAsked.released;
    expect(askedStems).toHaveLength(STEMS);
    expect(new Set(askedStems).size).toBe(STEMS);
    // The player waits for the stems: it is starting, not playing, and the build is running.
    // Held as they are, the stems hold both states, so the snapshot is stable until released.
    const heldState = await page.evaluate(
      () =>
        new Promise<{ playback: string; build: string }>((resolve) => {
          const shown = document.querySelector("main");
          const check = (): void => {
            if (shown?.dataset["playback"] === "starting" && shown?.dataset["build"] === "running") {
              resolve({ playback: shown.dataset["playback"], build: shown.dataset["build"] });
              return;
            }
            setTimeout(check, 100);
          };
          check();
        }),
    );
    expect(heldState).toEqual({ playback: "starting", build: "running" });
    stemsHeld.release();
    // The first sound of the new video, with the build state at that moment.
    const atSound = await page.evaluate(
      (sounds) =>
        new Promise<{ build: string; sounds: number }>((resolve) => {
          const shown = document.querySelector("main");
          const check = (): void => {
            if (shown?.dataset["playback"] === "playing" && window.soundStarts.length > sounds) {
              resolve({ build: shown.dataset["build"] ?? "", sounds: window.soundStarts.length - sounds });
              return;
            }
            setTimeout(check, 100);
          };
          check();
        }),
      soundsBefore,
    );
    // The sound started while later speeches were still held (the allowance is spent, and the
    // fake answers no speech past it until released) and the build was still running.
    expect(allowance.left).toBe(0);
    expect(atSound.sounds).toBeGreaterThan(0);
    expect(atSound.build).toBe("running");
    const line = `Click on "${VIDEO.title}": ${String(STEMS)} stems asked before any was answered (${String(kept.gone)} kept copies evicted first); the sound started with data-build=${atSound.build} while later speeches were held.`;
    console.log(line);
    test.info().annotations.push({ type: "click to sound", description: line });
    allowance.release();
    allowance = null;
    allowanceFrom = null;
    // Released, the held speeches answer and the build finishes.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const shown = document.querySelector("main");
          const check = (): void => {
            if (shown?.dataset["build"] === "done") {
              resolve();
              return;
            }
            setTimeout(check, 100);
          };
          check();
        }),
    );
    await expect(page.getByRole("alert")).toBeHidden();
  } finally {
    stemsHeld.release();
    allowance?.release();
    allowance = null;
    allowanceFrom = null;
    await page.unroute(isStem, holdStem);
  }
});

/** The waits of this test read the segments of the worklet's clock (`soundSegments`), as
 * `playFromTheStart()` does, not the seek bar. The bar's value is written by the
 * animation-frame render at most once a second (view.ts), and each read of it from the test
 * is a protocol call with a trace snapshot before and after it. In CI run 49106338990 (webkit,
 * PR #1436) the polls after the held speech was released returned the stopped value four
 * times in about a second, and the next read never returned: no snapshot, no screencast
 * frame and no further API call for the rest of the poll, which timed out at that same
 * value. The identical code passed on the rerun of that run, as it had on other runs: the
 * sound goes on, but a flooded driver cannot read the bar while the build burst that the
 * speech starts saturates the page. A segment arrives on the port with no frame in between
 * (the player reads its position from the same segments), a stopped one holds the position
 * at the limit, and one check in the page on a timer needs no round trip per read. The
 * limit of the test is the only guard of the waits, as in `playFromTheStart()`. */
test("one click plays a video while it narrates, stops where the narration is late, and goes on when the speech comes", async () => {
  const main = page.locator("main");
  // A slow narrator: it speaks the first 3 cues of this video, and holds the next one until the
  // test releases it. The build of the video before this test may still have speeches in work
  // when the click comes: it stops at the click, after the request in progress, and those
  // speeches reach the fake before the first cue of this video, its title. So the allowance
  // counts from that title (allowanceFrom): waiting for that build to be done first made this
  // test wait for a whole window of another video, which on a slow browser took over a minute.
  allowance = { left: 3, ...holding() };
  allowanceFrom = LATE_VIDEO;
  await videosTab(page);
  const before = await page.evaluate(() => window.soundSegments.length);
  await videos().filter({ hasText: LATE_VIDEO }).click();
  // Playback starts before the late cue is narrated.
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await page.evaluate(
    (goal) =>
      new Promise<void>((resolve) => {
        const check = (): void => {
          const chosen =
            document.querySelector("nav ol button[aria-current=true]")?.textContent.includes(goal.title) ?? false;
          const segments = window.soundSegments.slice(goal.segments);
          const last = segments.at(-1);
          const position = last
            ? last.at + (last.moving ? Math.max(0, last.context.currentTime - last.time) * last.speed : 0)
            : 0;
          if (
            chosen &&
            document.querySelector("main")?.dataset["playback"] === "playing" &&
            segments.some((segment) => segment.moving) &&
            position > 1
          ) {
            resolve();
            return;
          }
          setTimeout(check, 100);
        };
        check();
      }),
    { segments: before, title: LATE_VIDEO },
  );
  // It stops at the start of the late cue, with no special state: a stopped segment past 1 s
  // that holds the same position for a second (a moving segment would move it).
  const stopped = await page.evaluate(
    (count) =>
      new Promise<number>((resolve) => {
        let held: { at: number; since: number } | null | undefined = null;
        const check = (): void => {
          const last = window.soundSegments.slice(count).at(-1);
          if (last && !last.moving && last.at > 1) {
            const now = window.performance.now();
            if (!held || held.at !== last.at) held = { at: last.at, since: now };
            else if (now - held.since >= 1_000) {
              resolve(last.at);
              return;
            }
          } else held = null;
          setTimeout(check, 100);
        };
        check();
      }),
    before,
  );
  await expect(main).toHaveAttribute("data-playback", "playing");
  expect(allowance.left).toBe(0);
  // It goes on once the cue has its sound. The wait is in the page before the release, so no
  // read of the test lands in the burst that the speech starts.
  const resumed = page.evaluate(
    (goal) =>
      new Promise<void>((resolve) => {
        const check = (): void => {
          const last = window.soundSegments.slice(goal.segments).at(-1);
          const position = last
            ? last.at + (last.moving ? Math.max(0, last.context.currentTime - last.time) * last.speed : 0)
            : 0;
          if (position > goal.stopped + 1) {
            resolve();
            return;
          }
          setTimeout(check, 100);
        };
        check();
      }),
    { segments: before, stopped },
  );
  allowance.release();
  allowance = null;
  allowanceFrom = null;
  await resumed;
  await expect(page.getByRole("alert")).toBeHidden();
});

/** Plays the first video of the list from 0:00. A click on the video that is chosen already
 * plays it on from its position. The click shows on a later frame: until then `data-playback`
 * and the chosen row still show the video before the click, which may already say `playing`,
 * and a sound of that video may start after the count taken before the click. Wait until the
 * click shows on the first video rendered at 0, and its position has moved past 1: the
 * callers pause it there, and `playing` alone is not that place (it also shows while the
 * sound holds at the position it reached, waiting for the build). The callers still check
 * the seek bar itself past 1 before they pause, so this wait only has to know that the
 * sound of this click carries the position past 1. The position is the condition, so the
 * wait stops on it alone and the limit of the test is the only guard.
 *
 * The position comes from the segments of the worklet's clock (`soundSegments`), not from
 * the seek bar: the bar's value is written by the animation-frame render, at most once a
 * second, and under the load of the build in WebKit the frames lag the sound by seconds
 * (and may stop for a while), so the bar can still read 0 when the sound is past 1. A
 * segment arrives on the port with no frame in between, and a stopped segment holds the
 * position where the sound holds, so a hold at or before 1 does not pass. Only segments
 * after the count before the click count, and the position is of the last of them: the
 * pause of the video before the click stops at the seek start, before 1.
 *
 * The check runs in the page on a timer, as one evaluate: not on animation frames, which
 * the load may stop producing, and not as a loop of evaluates from the test, each with
 * its trace snapshot. In the failing trace (CI run 49101893704) that loop made 40
 * evaluates in about a second with the position still 0, and the next evaluate never
 * returned (its snapshot before it did): the page saturated by the build burst stops
 * answering a flooded driver, while a timer check between the tasks of the burst still
 * runs, and needs no round trip to do it. */
const playFromTheStart = async (): Promise<void> => {
  await page.evaluate(() => {
    const bar = document.querySelector<HTMLInputElement>(".seek");
    if (!bar) throw new Error("no seek bar");
    bar.value = "0";
    bar.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await videosTab(page);
  const before = await page.evaluate(() => ({
    sounds: window.soundStarts.length,
    segments: window.soundSegments.length,
  }));
  await videos().first().click();
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let reset = false;
        const check = (): void => {
          const chosen =
            document.querySelector("nav ol button[aria-current=true]") ===
            document.querySelectorAll("nav ol button")[0];
          const seek = document.querySelector<HTMLInputElement>(".seek");
          if (chosen && Number(seek?.value ?? 0) <= 1) reset = true;
          if (reset) {
            const segments = window.soundSegments.slice(count.segments);
            const last = segments.at(-1);
            const position = last
              ? last.at + (last.moving ? Math.max(0, last.context.currentTime - last.time) * last.speed : 0)
              : 0;
            if (
              chosen &&
              document.querySelector("main")?.dataset["playback"] === "playing" &&
              window.soundStarts.length > count.sounds &&
              segments.some((segment) => segment.moving) &&
              position > 1
            ) {
              resolve();
              return;
            }
          }
          setTimeout(check, 100);
        };
        check();
      }),
    before,
  );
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
  await press(play);
  await expect(main).toHaveAttribute("data-playback", "paused");
  const paused = await position();
  await page.evaluate(() => window.fakeAudio.hide());
  await page.evaluate(() => {
    window.fakeAudio.show();
  });
  await press(play);
  // The player does not play during the interruption: the position stays until it ends.
  await expect(main).toHaveAttribute("data-playback", "playing");
  expect(await position()).toBe(paused);
  // Safari keeps resume() pending only when the click called it while interrupted.
  expect(await page.evaluate(() => window.fakeAudio.resumesWhileInterrupted)).toBeGreaterThan(0);
  await page.evaluate(() => {
    window.fakeAudio.end();
  });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(paused + 1);
  await expect(page.getByRole("alert")).toBeHidden();
  await press(play);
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
  // The page sees the interruption at its next frame, and holds: the position of the frame after it
  // is the position until the interruption ends.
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

test("a sound that does not start stops the app with the error screen", async () => {
  // The app stopped in the test before: load the page again and play the first video.
  await page.reload();
  await videosTab(page);
  await videos().first().click();
  const main = page.locator("main");
  const play = page.locator("main button.play");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await press(play);
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.evaluate(async () => {
    window.fakeAudio.failure = "the audio device is gone";
    await window.fakeAudio.suspend();
  });
  await press(play);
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
  await page.goto("/a-long-music-video/?src=linked/equity-formula.zip");
  await expectListed();
  await expect(page.locator("nav ol button[aria-current=true]")).toHaveAccessibleName("1. A Long Music Video");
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

const DIST = PAGES_SITE;

/** The built index.html. */
const builtPage = (): string => readFileSync(join(DIST, "index.html"), "utf8");

/** The build's id: the folder of the entry chunks in `aula-npm/assets/`. */
function buildId(): string {
  const id = /src="\.\/aula-npm\/assets\/([\da-f]{8})\/index\.js"/.exec(builtPage())?.[1];
  if (id == null) throw new Error("index.html has no entry script in aula-npm/assets/<id>/");
  return id;
}

/** index.html as an old build made it: another version, and an entry script that is not on the server. */
const oldPage = (): string =>
  builtPage()
    .replace(`./aula-npm/assets/${buildId()}/index.js`, "./aula-npm/assets/0ld0b11d/index.js")
    .replace(/("kind":"static","version":")[^"]*/, "$1old");

/** The row of `VIDEO` in the list of the page of the series at the site root (#1642): the root of
 * fixtures/pages is a series. */
const seriesItem = (other: Page) => other.locator(`.series-page ol.videos .item[data-id="${VIDEO.name}"]`);

/** A new page with an idle narrator. It counts its document requests, and the answers to the
 * inline script's fetch of the page (`checks`). */
async function countingPage(browser: Browser): Promise<{ other: Page; documents: Request[]; checks: string[] }> {
  const other = await browser.newPage();
  await fakeNarrator(other, idleNarrators, 0);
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
  await using _opened = other;
  let answered = false;
  await other.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document" || answered) return route.fallback();
    answered = true;
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: oldPage() });
  });
  await other.goto("/");
  await expect(seriesItem(other)).toBeVisible();
  expect(documents).toHaveLength(2);
});

test("an old page that stays old does not load again and again", async ({ browser }) => {
  const { other, documents, checks } = await countingPage(browser);
  await using _opened = other;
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
  await using _opened = other;
  await other.goto("/");
  await expect.poll(() => checks.length).toBe(1);
  await expect(seriesItem(other)).toBeVisible();
  await other.waitForTimeout(1_000);
  expect(documents).toHaveLength(1);
});

test("one held load: the splash paints before any script, the voice downloads from the HTML, the sidebar renders from the site list before the engine, and the pool workers start from the build's folder", async ({
  browser,
}) => {
  const id = buildId();
  const assets = join(DIST, "aula-npm", "assets");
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

  await using other = await browser.newPage();
  // The real narrator: the workers of the pool, by name.
  await other.addInitScript(() => {
    const names: string[] = [];
    window.workerUrls = names;
    Object.defineProperty(window, "Worker", {
      value: new Proxy(Worker, {
        construct: (real, args: [URL | string, (WorkerOptions | null | undefined)?]) => {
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
  const weights: string[] = [];
  other.on("request", (request) => {
    if (isSiteWeights(request.url())) weights.push(request.url());
  });
  const started = other.waitForEvent("worker", (worker) => worker.url().includes("/pool-worker.js"));
  // Held: the entry script and the wasm files. Only the inline script of the HTML can ask for the
  // voice file, and only the HTML paints the splash.
  const scripts = holding();
  await other.route("**/assets/**/*.js", async (route) => {
    await scripts.released;
    await route.continue();
  });
  const wasmGate = holding();
  await other.route("**/*.wasm", async (route) => {
    await wasmGate.released;
    await route.continue();
  });
  await other.goto("/a-long-music-video/", { waitUntil: "commit" });
  // No script has run: the HTML alone shows the splash, over the whole window, with its rows.
  const splash = other.locator("#splash");
  await expect(splash).toBeVisible();
  // The page has the text of each language, and shows the text of its `lang` only (#1943).
  await expect(other.locator("#splash .splash-status")).toHaveText("Loading aula…", { useInnerText: true });
  expect(
    await other
      .locator("#splash li")
      .evaluateAll((items) =>
        items.map((item) =>
          [...item.querySelectorAll<HTMLElement>(".splash-label, .splash-detail")].map((one) => one.innerText).join(""),
        ),
      ),
  ).toEqual(["AppLoading…", "EngineWaiting", "VideosWaiting", "VoiceWaiting"]);
  const viewport = other.viewportSize();
  expect(await splash.boundingBox()).toMatchObject({ x: 0, y: 0, ...viewport });
  await expect(other.locator("main")).toHaveCount(0);
  // The voice download starts from the HTML, before the scripts and the engine.
  await expect.poll(() => weights.length, { timeout: 30_000 }).toBe(1);
  await expect(other.locator('#splash li[data-stage="app"]')).not.toHaveAttribute("data-mode", "done");

  // The script runs, and the engine's wasm is in flight: each stage says what it waits for.
  scripts.release();
  await expect(other.locator("#splash .splash-status")).toHaveText("Loading the engine…");
  await expect(other.locator('#splash li[data-stage="app"]')).toHaveAttribute("data-mode", "done");
  await expect(other.locator('#splash li[data-stage="engine"] .splash-detail')).toHaveText("Loading the engine…");
  await expect(other.locator('#splash li[data-stage="videos"] .splash-detail')).toHaveText("3 videos");
  // The page's script reads the request in flight: the splash shows the download while the engine
  // has not loaded.
  await expect(other.locator('#splash li[data-stage="voice"] .splash-detail')).toHaveText(/^Downloaded$|^Downloading/, {
    timeout: 60_000,
  });
  // The sidebar renders from the site list while the engine wasm is held, and no worker of the cues
  // may start until loadBuiltVideos() finishes: only the build and the render run.
  await videosTab(other);
  const list = other.getByRole("list", { name: "Videos" }).getByRole("button");
  await expect(list).toHaveCount(LISTED.length);
  for (const [index, { name, chapters }] of LISTED.entries()) {
    await expect(list.nth(index)).toHaveAccessibleName(name);
    await expect(list.nth(index)).toHaveAccessibleDescription(chapters);
  }
  await expect(other.getByRole("navigation").getByRole("status")).toBeHidden();
  const before = await other.evaluate(() => window.workerUrls ?? []);
  expect(before).toEqual(["aula-pool", "aula-pool"]);
  // While the engine WASM is held, chapter code has not run: no MathJax yet (#626). After the
  // engine loads, the first video is chosen paused and its build may await MathJax.
  expect(requests.filter((p) => /tex-mathjax|mathjax/i.test(p))).toEqual([]);
  // The page starts the workers of its pool from the build's folder.
  expect(new URL((await started).url()).pathname).toBe(`/aula-npm/assets/${id}/pool-worker.js`);
  // The page behind the splash is laid out already: the player and the side column do not move
  // when the splash goes. (The side column is as high as the viewport, #1202, and the first scene
  // gives the player its height: #1039. The player is centred in its column, #1204: its middle
  // stays.)
  const laidOut = other.locator("main .player, main .side");
  const boxes = (): Promise<{ x: number; middle: number; width: number }[]> =>
    laidOut.evaluateAll((all) =>
      all.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, middle: y + height / 2, width };
      }),
    );
  const laidOutBefore = await boxes();
  expect(laidOutBefore).toHaveLength(2);
  await expect(splash).not.toHaveAttribute("data-state", "done");

  wasmGate.release();
  // The first cues of the build start more workers: one for each cue in work, up to the size of
  // the pool.
  await expect
    .poll(() => other.evaluate(() => (window.workerUrls ?? []).length), { timeout: 60_000 })
    .toBeGreaterThan(before.length);
  expect((await other.evaluate(() => window.workerUrls ?? [])).slice(0, before.length)).toEqual(before);
  // The splash goes when the first picture shows, and the layout behind it did not move.
  await expect(other.locator(".stage > canvas[data-index]:not([hidden])")).toHaveCount(1, { timeout: 60_000 });
  await expect(splash).toHaveAttribute("data-state", "done");
  await expect(splash).toBeHidden();
  expect(await boxes()).toEqual(laidOutBefore);
  // The engine is ready, and the voice download happened once.
  await expect(other.locator('#splash li[data-stage="engine"] .splash-detail')).toHaveText("Ready", {
    timeout: 60_000,
  });
  // With the real narrator the voice stage goes on from Downloaded to Ready, when its worker has
  // the model: the download is still the one request above.
  await expect(other.locator('#splash li[data-stage="voice"] .splash-detail')).toHaveText("Ready", {
    timeout: 60_000,
  });
  expect(weights).toHaveLength(1);
  // The one site list request is at the name that the page gives (#1314).
  expect(requests.filter((p) => /^\/site-[0-9a-f]{8}\.json$/.test(p))).toHaveLength(1);
  expect(requests).not.toContain("/site.json");
  expect(requests.filter((p) => /esbuild/i.test(p))).toEqual([]);
  expect(requests.filter((p) => p.endsWith(".ts"))).toEqual([]);
  expect(requests.filter((p) => p.startsWith("/tree/"))).toEqual([]);
});

test("the MD segment of the view switch shows the Markdown of the video, made in the browser, in the article at 360px", async () => {
  // The shared page already shows the first video, chosen and paused: only the width changes.
  await page.setViewportSize({ width: 360, height: 640 });
  const markdown = page.locator(".title-block .views a.markdown");
  await expect(markdown).toHaveText("MD");
  await expect(markdown).toBeVisible({ timeout: 60_000 });
  // Its href, resolved against the URL of the page, is the Markdown of the article: no file.
  const resolved = async (): Promise<string> => {
    const url = new URL((await markdown.getAttribute("href")) ?? "", page.url());
    return `${url.pathname}${url.hash}`;
  };
  expect(await resolved()).toBe("/a-long-music-video/article/#markdown");
  await expect(markdown).not.toHaveAttribute("aria-current", /./);
  const box = await markdown.boundingBox();
  expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  // A move to the article in the app (the page does not load again): the MD href is the same.
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Article" }).click();
  await expect(page).toHaveURL(/\/a-long-music-video\/article\/$/);
  await expect(page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Article" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(await resolved()).toBe("/a-long-music-video/article/#markdown");
  // The article shows the Markdown in place of its sections, and the MD segment is current. The
  // site has no file of it: the build made it from the running video.
  await markdown.click();
  await expect(page).toHaveURL(/\/a-long-music-video\/article\/#markdown$/);
  await expect(markdown).toHaveAttribute("aria-current", "page");
  const text = page.locator("main article pre#markdown");
  await expect(text).toContainText("# A Long Music Video");
  await expect(text).toContainText("## 1. A seed is planted");
  await expect(text).toContainText("The sprout drinks the steady air through the field and the work begins again.");
  await expect(page.locator("main article h1")).toHaveCount(0);
  expect((await page.request.get(new URL("/a-long-music-video/index.md", page.url()).href)).status()).toBe(404);
  // The Article segment shows the sections again.
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Article" }).click();
  await expect(page.locator("main article h1")).toHaveText("A Long Music Video");
  await expect(text).toHaveCount(0);
});

test("a script that does not load: the splash says so, with no page behind it", async ({ browser }) => {
  await using other = await browser.newPage();
  await other.route("**/assets/**/*.js", (route) => route.abort());
  await other.goto("/");
  await expect(other.locator("#splash")).toBeVisible();
  await expect(other.locator("#splash .splash-status")).toHaveText("The app did not load. Reload the page.");
  await expect(other.locator("#splash")).toHaveAttribute("data-failed", "");
});
