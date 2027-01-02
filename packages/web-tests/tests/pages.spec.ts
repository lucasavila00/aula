import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser, Page, Request, Route } from "@playwright/test";

import { chaptersTab, openPlaylist, playlistItems, test, views, waitForPage } from "../test.ts";
import { expect } from "@playwright/test";
import { isSiteWeights, STEMS } from "../hosts.ts";
import { playerChunk } from "../site-names.ts";
import { PAGES_SITE } from "../sites.ts";
import { fakeVoice, idleVoice } from "../fake-voice.ts";
import { indicatorOnStage } from "../on-stage.ts";
import { press } from "../controls.ts";
import { countStarts } from "../sound-starts.ts";

// The pages fixture site (`aula build` in fixtures/pages, see sites.ts), served as static files.
// The page lists the fixture videos of `fixtures/pages/` from the built site list
// (`site-<hash>.json`) that the command wrote, and opens one: it speaks and plays it.
// The test puts a fake in place of the voice worker (fake-voice.ts): it gives silence, or an error that stops the app.
declare global {
  interface Window {
    /** Resolves when the fake voice gives the next speech: null, or the error of a failed speech. */
    speak(): Promise<string | null | undefined>;
    /** The time (`window.performance.now()`) of each speech request to the fake voice. */
    speakTimes: number[];
    /** The audio element of the page. */
    element: HTMLAudioElement;
    /** Where the element plays: the place in the sound of the video, in seconds (the test plays at speed 1), and whether it
     * moves. */
    soundPlace(): { at: number; moving: boolean };
    /** The names of the workers that a test page made. */
    workerUrls?: string[] | null | undefined;
  }
}

test.describe.configure({ mode: "serial" });

let page: Page;
/** Request pathnames observed on the main `page`. */
const siteRequests: string[] = [];

/** The count of the sentences that the page asked the fake voice to speak. */
let spoken = 0;

/** While set, the fake voice holds each sentence until the test releases it. `waiting` counts
 * the sentences that it holds. */
let gate: { released: Promise<void>; release: () => void; waiting: number } | null | undefined = null;
const holding = (): { released: Promise<void>; release: () => void; waiting: number } => {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { released: promise, release: resolve, waiting: 0 };
};

/** While set, the fake voice speaks `left` more sentences, and holds each one after them until
 * the test releases it. A sentence that it holds already does not count. */
let allowance: { left: number; released: Promise<void>; release: () => void } | null | undefined = null;

/** While set, the fake voice fails each speech with this error. */
let failure: string | null | undefined = null;

/** Milliseconds that the fake voice takes for each speech. */
let speakMs = 0;

/** The count of chapters of each fixture video of `fixtures/pages/`, as its rows show it. */
const CHAPTERS = {
  "a-long-music-video": "5 chapters",
  "a-second-music-video": "4 chapters",
  "a-late-video": "3 chapters",
};

/** The second fixture video of `fixtures/pages/`. */
const VIDEO = { name: "a-second-music-video", title: "A Second Music Video" };

/** The long fixture video of `fixtures/pages/`, with a long last chapter (about 1 minute). */
const SEEK_VIDEO = "A Long Music Video";

/** A fixture video of `fixtures/pages/` that no test before the test of a late voice plays. */
const LATE_VIDEO = "A Late Video Arrives Slowly";

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("request", (request) => {
    siteRequests.push(new URL(request.url()).pathname);
  });
  await page.exposeFunction("speak", async () => {
    spoken++;
    if (allowance) {
      if (allowance.left > 0) allowance.left--;
      else await allowance.released;
    }
    if (gate) {
      gate.waiting++;
      await gate.released;
    }
    if (failure == null && speakMs > 0) await new Promise((resolve) => setTimeout(resolve, speakMs));
    return failure;
  });
  await fakeVoice(
    page,
    () => {
      window.speakTimes = [];
      window.testVoice = async (length) => {
        window.speakTimes.push(window.performance.now());
        return (await window.speak()) ?? new Float32Array(length);
      };
    },
    0,
  );
  await page.addInitScript(countStarts);
  await page.addInitScript(() => {
    class Kept extends Audio {
      constructor() {
        super();
        window.element = this;
      }
    }
    Object.defineProperty(window, "Audio", { value: Kept });
    window.soundPlace = () => {
      const { currentTime, paused, seeking } = window.element;
      // Each generation of the sound has its own 100,000 seconds of the element (sound-output.ts of @beff/aula-voice).
      return { at: currentTime % 100_000, moving: !paused && !seeking };
    };
  });
  await page.goto("/a-long-music-video/");
});

test.afterAll(async () => {
  await page.close();
});

/** The list of videos that the playlist button opens. */
const videos = () => playlistItems(page);

/** The fixture videos of `fixtures/pages/`, in the order of `videos` in its aula.json: the name of each
 * button (its number and its title), its id, and its count of chapters, which shows under its
 * title (#1642). */
const LISTED = [
  { name: "1. A Long Music Video", id: "a-long-music-video", chapters: CHAPTERS["a-long-music-video"] },
  { name: "2. A Second Music Video", id: "a-second-music-video", chapters: CHAPTERS["a-second-music-video"] },
  { name: "3. A Late Video Arrives Slowly", id: "a-late-video", chapters: CHAPTERS["a-late-video"] },
];

/** The list shows the fixture videos in the order of aula.json, each with its count of chapters. */
const expectListed = async () => {
  await openPlaylist(page);
  await expect(page.locator(".playlist-page h1")).toHaveText("Music and time");
  await expect(videos()).toHaveCount(LISTED.length);
  for (const [index, { name, chapters }] of LISTED.entries()) {
    await expect(videos().nth(index).locator(".title")).toHaveText(name);
    await expect(videos().nth(index)).toContainText(chapters);
  }
};

test("the page lists the fixture videos; one click speaks a video and plays it without loading a source", async () => {
  await test.step("the page lists the fixture videos in the order of videos in fixtures/pages/aula.json, with numbers and their counts of chapters", async () => {
    await expectListed();
  });
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await videos().filter({ hasText: VIDEO.title }).click();
  await expect(page.locator(".video-title")).toHaveText(VIDEO.title);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
  await expect(page.locator("main")).toHaveAttribute("data-working", "false", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).toBeGreaterThan(0);
  expect(siteRequests.some((p) => /^\/site-[0-9a-f]+\.json$/.test(p))).toBe(true);
  expect(siteRequests).not.toContain("/site.json");
  expect(siteRequests.filter((p) => p.endsWith(".ts"))).toEqual([]);
});

test(
  "a seek into a chapter with no speech: its sound starts after the first sentences of that chapter",
  { tag: "@chromium" },
  async () => {
    // A voice that takes 150 ms for each sentence. It speaks one at a time.
    speakMs = 150;
    try {
      await page.evaluate(() => {
        window.sounds.length = 0;
      });
      // The voice speaks the first sentence (the title), and holds the next ones: the sound of the next minute is made
      // fast, and it must not be made before the seek.
      allowance = { left: 1, ...holding() };
      await openPlaylist(page);
      await videos().filter({ hasText: SEEK_VIDEO }).click();
      const main = page.locator("main");
      await expect(page.locator(".video-title")).toContainText(SEEK_VIDEO, { timeout: 60_000 });
      await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
      // The title plays: its sound started.
      await waitForPage(page, () => window.sounds.length > 0, null, { timeout: 60_000 });
      // The seek comes while the voice holds a sentence.
      gate = holding();
      const first = allowance;
      allowance = null;
      first.release();
      await expect.poll(() => gate?.waiting ?? 0, { timeout: 30_000 }).toBeGreaterThan(0);
      await expect(main).toHaveAttribute("data-working", "true");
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
          window.sounds.length = 0;
          const now = window.performance.now();
          seek.value = String(middle);
          seek.dispatchEvent(new Event("change", { bubbles: true }));
          return { at: now, to: middle, max: end };
        },
        minutes * 60 + seconds,
      );
      // The paint worker has the seek before the voice gives the sentence that it held.
      gate.release();
      gate = null;
      await expect
        .poll(() => page.evaluate(() => window.sounds.length), {
          message: "the sound starts after the first sentences at the seek",
          timeout: 30_000,
        })
        .toBeGreaterThan(0);
      const { sound, speeches } = await page.evaluate((seekAt) => {
        const plays = window.sounds[0] ?? Infinity;
        // The sentences that the voice got from the seek until the sound.
        const asked = window.speakTimes.filter((t) => t >= seekAt && t <= plays);
        return { sound: plays - seekAt, speeches: asked.length };
      }, at);
      const line = `A seek to second ${to.toFixed(1)} of ${max.toFixed(1)}: the sound starts ${String(Math.round(sound))} ms after the seek, after ${String(speeches)} speeches.`;
      console.log(line);
      test.info().annotations.push({ type: "seek to sound", description: line });
      // The sound starts when the 2 seconds after the seek are made: it waits for a few sentences, not for the whole chapter
      // (17 sentences).
      expect(speeches).toBeLessThanOrEqual(4);
      await expect(page.getByRole("alert")).toBeHidden();
      // A click on another video while the voice holds each sentence: the player waits, and the
      // loading indicator shows inside the stage (#992). This step has no time limit.
      gate = holding();
      await openPlaylist(page);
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
  },
);

/** The picture on the stage, if any: the canvas, when it shows a chapter. */
const picture = () => page.locator(".stage > canvas[data-index]:not([hidden])");

test(
  "the player of a video opens with it chosen and paused at 0:00, and shows its thumbnail",
  { tag: "@chromium" },
  async () => {
    // The URL of the first video: a test before this one chose another video.
    await page.goto("/a-long-music-video/");
    const main = page.locator("main");
    await expect(main).toHaveAttribute("data-playback", "paused");
    await expect(page.locator("main button.play")).toBeEnabled();
    // The thumbnail shows, with no click and no sound.
    await expect(picture()).toHaveAttribute("data-index", "thumbnail", { timeout: 15_000 });
    await expect(main).toHaveAttribute("data-playback", "paused");
    expect(await page.evaluate(() => window.sounds.length)).toBe(0);
    await expect(page.locator(".video-title")).toHaveText("A Long Music Video");
    await press(page.locator("main button.play"));
    await expect(main).toHaveAttribute("data-playback", "playing");
  },
);

/** Whether a request of the page, a worker's included, asks for a stem of a music bed. */
const isStem = (url: URL): boolean => url.pathname.endsWith(".wav");

test(
  "a click on another video starts its sound without waiting for the rest of its speech, and its stems load at the same time",
  { tag: "@chromium" },
  async () => {
    const main = page.locator("main");
    await openPlaylist(page);
    await videos().first().click();
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
    // The click comes when the sound of this video is made: each sentence after the click is of the new video.
    await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
    await openPlaylist(page);
    // This test held the two waits apart with the wall clock, from the click to "playing", which a
    // busy shared machine broke with no fault in the page (#1484). It holds the waits themselves
    // instead, and reads the order from the page's own state (`data-playback`, `data-working`,
    // `sounds`), the trace the tests above already read:
    //
    // - The stems of the new video's music load at the same time (aula-player saved/loader.ts asks for
    //   all of them at once), and the player does not sound before they are loaded. The route below
    //   holds each stem answer until the test releases it, so reaching every stem while none is
    //   answered proves they overlap: asked one after the other, the count would stay at the first
    //   stem until the release. The kept copies go first from the kept files of the page,
    //   or the click would read them there and ask for nothing. Where the cache holds none — on
    //   WebKit in this file's sequence it is present but empty at this point, though the stems
    //   still come from the network — the eviction deletes nothing and the route below is the
    //   proof on its own; the count kept is logged, never asserted.
    //   The page keeps the stems that it decoded (#1101), but since the load of the page above it has
    //   decoded only the bed of the first video, which has no take of this video's bed.
    // - The sound does not wait for the rest of the speech. The fake voice speaks the first 3
    //   sentences of this video (its title and the sentences after it fill the buffer playback
    //   starts with) and holds each one after them. The first sound must start, with `data-working` still
    //   `true`, before the test releases a held sentence.
    //
    // The waits are in-page checks and held promises, as in `playFromTheStart()` below: the limit
    // of the test is their only guard, and no duration decides the result.
    const kept = await page.evaluate(async (name) => {
      const cache = await caches.open(name);
      const wavs = (await cache.keys()).filter((key) => key.url.endsWith(".wav"));
      await Promise.all(wavs.map(async (key) => cache.delete(key)));
      return { gone: wavs.length, left: (await cache.keys()).filter((key) => key.url.endsWith(".wav")).length };
    }, "aula-assets");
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
    try {
      const soundsBefore = await page.evaluate(() => window.sounds.length);
      await videos().filter({ hasText: VIDEO.title }).click();
      // Every stem is asked for while no answer has gone out: the gate above releases none.
      await allAsked.released;
      expect(askedStems).toHaveLength(STEMS);
      expect(new Set(askedStems).size).toBe(STEMS);
      // The player waits for the stems: it is starting, not playing, and the paint worker works.
      // Held as they are, the stems hold both states, so the snapshot is stable until released.
      const heldState = await page.evaluate(
        () =>
          new Promise<{ playback: string; working: string }>((resolve) => {
            const shown = document.querySelector("main");
            const check = (): void => {
              if (shown?.dataset["playback"] === "starting" && shown?.dataset["working"] === "true") {
                resolve({ playback: shown.dataset["playback"], working: shown.dataset["working"] });
                return;
              }
              setTimeout(check, 100);
            };
            check();
          }),
      );
      expect(heldState).toEqual({ playback: "starting", working: "true" });
      stemsHeld.release();
      // The first sound of the new video, with the state of the paint worker at that moment.
      const atSound = await page.evaluate(
        (sounds) =>
          new Promise<{ working: string; sounds: number }>((resolve) => {
            const shown = document.querySelector("main");
            const check = (): void => {
              if (shown?.dataset["playback"] === "playing" && window.sounds.length > sounds) {
                resolve({ working: shown.dataset["working"] ?? "", sounds: window.sounds.length - sounds });
                return;
              }
              setTimeout(check, 100);
            };
            check();
          }),
        soundsBefore,
      );
      // The sound started while later sentences were still held.
      expect(allowance.left).toBe(0);
      expect(atSound.sounds).toBeGreaterThan(0);
      expect(atSound.working).toBe("true");
      const line = `Click on "${VIDEO.title}": ${String(STEMS)} stems asked before any was answered (${String(kept.gone)} kept copies evicted first); the sound started with data-working=${atSound.working} while later sentences were held.`;
      console.log(line);
      test.info().annotations.push({ type: "click to sound", description: line });
      allowance.release();
      allowance = null;
      // Released, the voice speaks the rest.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const shown = document.querySelector("main");
            const check = (): void => {
              if (shown?.dataset["working"] === "false") {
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
      await page.unroute(isStem, holdStem);
    }
  },
);

/** The waits of this test read where the audio element plays (`soundPlace`), not the seek bar: the page writes the value of
 * the bar at most once a second, in an animation frame, and a busy page has few of them. Each wait is one check in the page
 * on a timer, so it needs no round trip for each read. The limit of the test is the only guard of the waits. */
test(
  "one click plays a video while the voice speaks, stops where the voice is late, and goes on when the speech comes",
  { tag: "@chromium" },
  async () => {
    const main = page.locator("main");
    // The sound of the video before this test is made: each sentence after the click is of this video. The voice is slow:
    // it speaks the first 3 sentences, and holds the next one until the test releases it.
    await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
    allowance = { left: 3, ...holding() };
    await openPlaylist(page);
    const before = await page.evaluate(() => window.sounds.length);
    await videos().filter({ hasText: LATE_VIDEO }).click();
    // Playback starts before the late sentence is spoken.
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
    await page.evaluate(
      (goal) =>
        new Promise<void>((resolve) => {
          const check = (): void => {
            const chosen = document.querySelector(".video-title")?.textContent === goal.title;
            if (
              chosen &&
              document.querySelector("main")?.dataset["playback"] === "playing" &&
              window.sounds.length > goal.sounds &&
              window.soundPlace().at > 1
            ) {
              resolve();
              return;
            }
            setTimeout(check, 100);
          };
          check();
        }),
      { sounds: before, title: LATE_VIDEO },
    );
    // It stops at the start of the late sentence, with no special state: the element holds the same
    // place past 1 s for a second.
    const stopped = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let held: { at: number; since: number } | null | undefined = null;
          const check = (): void => {
            const last = window.soundPlace();
            if (last.at > 1) {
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
    );
    await expect(main).toHaveAttribute("data-playback", "playing");
    expect(allowance.left).toBe(0);
    // It goes on once the sentence has its sound. The wait is in the page before the release, so no
    // read of the test lands in the burst that the speech starts.
    const resumed = page.evaluate(
      (goal) =>
        new Promise<void>((resolve) => {
          const check = (): void => {
            const position = window.soundPlace().at;
            if (position > goal.stopped + 1) {
              resolve();
              return;
            }
            setTimeout(check, 100);
          };
          check();
        }),
      { stopped },
    );
    allowance.release();
    allowance = null;
    await resumed;
    await expect(page.getByRole("alert")).toBeHidden();
  },
);

/** Plays the first video of the list from 0:00, until its sound is past 1 s. A click on the video that is chosen already
 * plays it on from its position, so the seek bar goes to 0 first. The wait is one check in the page on a timer, of the place
 * of the audio element (`soundPlace`). */
const playFromTheStart = async (): Promise<void> => {
  await page.evaluate(() => {
    const bar = document.querySelector<HTMLInputElement>(".seek");
    if (!bar) throw new Error("no seek bar");
    bar.value = "0";
    bar.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await openPlaylist(page);
  const sounds = await page.evaluate(() => window.sounds.length);
  const before = { sounds, title: "A Long Music Video" };
  await videos().first().click();
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let reset = false;
        const check = (): void => {
          const chosen = document.querySelector(".video-title")?.textContent === count.title;
          const seek = document.querySelector<HTMLInputElement>(".seek");
          if (chosen && Number(seek?.value ?? 0) <= 1) reset = true;
          if (reset) {
            if (
              chosen &&
              document.querySelector("main")?.dataset["playback"] === "playing" &&
              window.sounds.length > count.sounds &&
              window.soundPlace().at > 1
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

test(
  "the system stops the sound, for example for a call: the player pauses, and a click or the play key of the system plays on from there",
  { tag: "@safari" },
  async () => {
    await playFromTheStart();
    const main = page.locator("main");
    const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
    await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
    await page.evaluate(() => {
      window.element.pause();
    });
    await expect(main).toHaveAttribute("data-playback", "paused");
    const at = await position();
    await press(page.locator("main button.play"));
    await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(at);
    await press(page.locator("main button.play"));
    await expect(main).toHaveAttribute("data-playback", "paused");
    const second = await position();
    await page.evaluate(() => window.element.play());
    await expect(main).toHaveAttribute("data-playback", "playing");
    await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(second);
    await expect(page.getByRole("alert")).toBeHidden();
  },
);

test("an error in the voice worker stops the app with the error screen", async () => {
  failure = "the GPU device was lost";
  await page.reload();
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 30_000 });
  await expect(screen).toContainText("the GPU device was lost");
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
  await openPlaylist(page);
  await videos().first().click();
  const main = page.locator("main");
  const play = page.locator("main button.play");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 15_000 });
  await press(play);
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.evaluate(() => {
    window.element.play = () => Promise.reject(new DOMException("the audio device is gone", "NotSupportedError"));
  });
  await press(play);
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.");
  await expect(screen).toContainText("the audio device is gone");
  await expect(page.locator("main")).toHaveCount(0);
});

test(
  "a page opened with a src parameter downloads nothing from it and shows the site",
  { tag: "@chromium" },
  async () => {
    // aula once opened the zip at the URL of a `src` parameter (#905): the page now does not read it.
    const asked: string[] = [];
    const listen = (request: Request): void => {
      // The path of the request: the page's own URL has the zip's URL only in its query.
      if (new URL(request.url()).pathname.includes("linked")) asked.push(request.url());
    };
    page.on("request", listen);
    await page.goto("/a-long-music-video/?src=linked/equity-formula.zip");
    await expectListed();
    await page.goBack();
    await expect(page.locator(".video-title")).toHaveText("A Long Music Video");
    // The intro of the first video shows.
    await expect(picture()).toHaveCount(1, { timeout: 60_000 });
    page.off("request", listen);
    expect(asked).toEqual([]);
    await expect(page.locator("nav button", { hasText: "Open the video from" })).toHaveCount(0);
    await expect(page.getByRole("alert")).toBeHidden();
  },
);

// After a deploy, a browser can have an old index.html in its cache (GitHub Pages lets it keep a
// file for 10 minutes), which names the files of the old build (#504). The inline script of the
// page gets the page again from the server and loads it again one time when the new page names
// another entry script. The tests answer the document requests with a changed index.html: the
// script's own fetch is not a document request, so it gets the real file.

/** The built index.html. */
const builtPage = (): string => readFileSync(join(PAGES_SITE, "index.html"), "utf8");

/** index.html as an old build made it: another version, and an entry script that is not on the server. */
const oldPage = (): string =>
  builtPage()
    .replace(`src="./${playerChunk("index")}"`, 'src="./aula-npm/assets/index-0ld0b11d.js"')
    .replace(/("version":")[^"]*/, "$1old");

/** The card of `VIDEO` on the page of the project, the root of the site. */
const cardOf = (other: Page) => other.locator(`.landing .card[data-id="${VIDEO.name}"]`);

/** A new page with an idle voice. It counts its document requests, and the answers to the
 * inline script's fetch of the page (`checks`). */
async function countingPage(browser: Browser): Promise<{ other: Page; documents: Request[]; checks: string[] }> {
  const other = await browser.newPage();
  await fakeVoice(other, idleVoice, 0);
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

test("an old page from the cache loads the page again one time", { tag: "@chromium" }, async ({ browser }) => {
  const { other, documents } = await countingPage(browser);
  await using _opened = other;
  let answered = false;
  await other.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document" || answered) return route.fallback();
    answered = true;
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: oldPage() });
  });
  await other.goto("/");
  await expect(cardOf(other)).toBeVisible();
  expect(documents).toHaveLength(2);
});

test("an old page that stays old does not load again and again", { tag: "@chromium" }, async ({ browser }) => {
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

test("a current page does not load again", { tag: "@chromium" }, async ({ browser }) => {
  const { other, documents, checks } = await countingPage(browser);
  await using _opened = other;
  await other.goto("/");
  await expect.poll(() => checks.length).toBe(1);
  await expect(cardOf(other)).toBeVisible();
  await other.waitForTimeout(1_000);
  expect(documents).toHaveLength(1);
});

test("one held load: the skeleton paints before any script, the voice downloads from the HTML, the side column shows after the first picture, and each worker starts from the script that the page names", async ({
  browser,
}) => {
  await using other = await browser.newPage();
  // The real voice: the workers of the page, by name.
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
  const weights: string[] = [];
  other.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
    if (isSiteWeights(request.url())) weights.push(request.url());
  });
  const scriptsOfWorkers: string[] = [];
  other.on("worker", (worker) => scriptsOfWorkers.push(new URL(worker.url()).pathname));
  // Held: the scripts and the wasm files. Only the inline script of the HTML can ask for the
  // voice file, and only the HTML paints the skeleton.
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
  // No script has run: the HTML alone shows the skeleton, over the whole window.
  const splash = other.locator("#splash");
  await expect(splash).toBeVisible();
  // The page has the text of each language, and gives a screen reader the text of its `lang` only (#1943).
  await expect(splash.getByRole("status")).toHaveText("Loading", { useInnerText: true });
  expect(await splash.boundingBox()).toMatchObject({ x: 0, y: 0, ...other.viewportSize() });
  await expect(other.locator("main")).toHaveCount(0);
  // The voice download starts from the HTML, before the scripts.
  await expect.poll(() => weights.length, { timeout: 30_000 }).toBe(1);

  // The scripts run: the player is under the skeleton while the wasm files are held.
  scripts.release();
  await expect(other.locator("main")).toHaveCount(1);
  await expect(splash).not.toHaveAttribute("data-state", "done");
  wasmGate.release();

  // The skeleton leaves the page after the first picture, when React has rendered.
  await expect(other.locator(".stage > canvas[data-index]:not([hidden])")).toHaveCount(1, { timeout: 60_000 });
  await expect(splash).toHaveCount(0);
  await expect(other.locator(".video-title")).toHaveText("A Long Music Video");
  // One worker paints, one makes the bitmaps of the pictures and one speaks, each from the script of this build.
  await expect.poll(() => scriptsOfWorkers.length, { timeout: 60_000 }).toBe(3);
  expect(scriptsOfWorkers.toSorted()).toEqual(
    ["bitmap-worker", "paint-worker", "voice-worker"].map((name) => `/${playerChunk(name)}`),
  );
  expect((await other.evaluate(() => window.workerUrls ?? [])).toSorted()).toEqual([
    "aula-bitmaps",
    "aula-paint",
    "aula-voice",
  ]);
  // The voice download happened once.
  expect(weights).toHaveLength(1);
  // The one site list request is at the name that the page gives (#1314).
  expect(requests.filter((p) => /^\/site-[0-9a-f]{8}\.json$/.test(p))).toHaveLength(1);
  expect(requests).not.toContain("/site.json");
  expect(requests.filter((p) => p.endsWith(".ts"))).toEqual([]);
});

test(
  "the Markdown button of the view switch shows the Markdown of the video, in the article at 360px",
  { tag: "@chromium" },
  async () => {
    await page.goto("/a-long-music-video/");
    await page.setViewportSize({ width: 360, height: 640 });
    const markdown = views(page).getByRole("tab", { name: "Markdown" });
    await expect(markdown).toBeVisible({ timeout: 60_000 });
    const box = await markdown.boundingBox();
    expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
    // From the player, it opens the article with the Markdown in place of its sections. The site has no
    // file of it: the page has it from the build.
    await markdown.click();
    await expect(page).toHaveURL(/\/a-long-music-video\/article\/$/);
    await expect(markdown).toHaveAttribute("aria-selected", "true");
    const text = page.locator("main article pre.markdown");
    await expect(text).toContainText("# A Long Music Video");
    await expect(text).toContainText("## 1. A seed is planted");
    await expect(text).toContainText("The sprout drinks the steady air through the field and the work begins again.");
    await expect(page.locator("main article h1")).toHaveCount(0);
    expect((await page.request.get(new URL("/a-long-music-video/index.md", page.url()).href)).status()).toBe(404);
    // The Article segment shows the sections again.
    await views(page).getByRole("tab", { name: "Article" }).click();
    await expect(page.locator("main article h1")).toHaveText("A Long Music Video");
    await expect(text).toHaveCount(0);
  },
);

test(
  "a script that does not load: the splash says so, with no page behind it",
  { tag: "@chromium" },
  async ({ browser }) => {
    await using other = await browser.newPage();
    await other.route("**/assets/**/*.js", (route) => route.abort());
    await other.goto("/");
    await expect(other.locator("#splash")).toBeVisible();
    await expect(other.locator("#splash .splash-error")).toHaveText("The app did not load.", { useInnerText: true });
    await expect(other.locator("#splash")).toHaveAttribute("data-failed", "");
  },
);
