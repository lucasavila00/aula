import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { newHostedPage } from "../hosts.ts";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// Each path of the player, as a viewer sees it (#773): the first play, a click on a ready chapter,
// on a chapter seen before, on a new chapter, a click while the narrator is busy, pause and resume,
// a seek, the end of a chapter and of the video, a reload, an error and a slow network. The page is
// the site of the examples (`aula site examples`), with the real build worker and a fake narrator
// that the test controls (controlled-narrator.ts): it can hold each speech, as a slow narrator.
//
// At each step, the test checks what the viewer sees: the loading indicator on the player (a
// status line that names what the player waits for, with "…"), the ring on the chapter that loads (`aria-busy` on its
// button), and the icon of the play button. The rules (#764, #771):
//
// - When playback waits for the build for longer than 150 ms, the indicator shows.
// - When the sound of the chapter starts, the indicator and the ring are gone.
// - When there is no wait, the indicator never shows.
// - When the video is paused or ended, no indicator shows.
//
// The test knows that the sound started from the page (each sound that the page starts), and that
// the build is ready from `data-build`: it uses no fixed sleeps.

declare global {
  interface Window {
    /** True after the indicator or a ring showed, since the last `watch`. */
    sawLoading: boolean;
  }
}

test.describe.configure({ mode: "serial" });

const VIDEO = "Bank Funding and Solvency";

let page: Page;

/** The texts that the page asked the narrator to speak, in order. */
const spoken: string[] = [];

/** While set, the narrator holds each speech until the test releases it. `waiting` counts the
 * speeches that it holds. */
let gate: { released: Promise<void>; release: () => void; waiting: number } | null = null;
const hold = (): void => {
  const { promise, resolve } = Promise.withResolvers<void>();
  gate = { released: promise, release: resolve, waiting: 0 };
};
const release = (): void => {
  gate?.release();
  gate = null;
};
/** Answers the speeches that the narrator holds now, and holds the next ones. */
const answerHeld = (): void => {
  gate?.release();
  hold();
};

/** The count of the speeches that the page asked for since it loaded. */
let asked = 0;

/** While set, the narrator fails each speech with this error. */
let failure: string | null = null;

/** Sets up `target`: the fake narrator answers from the state of this module. */
const open = async (target: Page): Promise<void> => {
  await target.exposeFunction("narrate", async (words: string[]) => {
    // The first speech of a page is never held: the splash ends when the first video is drawn,
    // and the clock of a cue is its speech. It is the title of `VIDEO`, the first video of the list.
    const held = asked++ === 0 ? null : gate;
    if (held) {
      held.waiting++;
      await held.released;
    }
    if (failure !== null) return { error: failure };
    spoken.push(words.join(" "));
    const times = words.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
    return { words: times, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await fakeNarrator(target, controlledNarrator);
};

test.beforeAll(async ({ browser }) => {
  page = await newHostedPage(browser);
  await open(page);
  // The narrator holds every speech but the first (the title) from the start, so only the title
  // card is ready before the first play, however long the page takes to load.
  hold();
  await page.goto("/");
});

test.afterAll(async () => {
  release();
  await page.close();
});

test.afterEach(() => {
  const info = test.info();
  // A failed step must not leave the narrator held for the next one. (The click on a new chapter
  // leaves it busy for the next step on purpose.)
  if (info.status === info.expectedStatus) return;
  release();
  failure = null;
});

const main = () => page.locator("main");
const indicator = () => page.locator("main .player .busy");
/** A text of the indicator while the player waits: each one names its step, with "…". */
const WAITS = /…/;
const rings = () => page.locator('main .chapters button[aria-busy="true"]');
const chapters = () => page.getByRole("list", { name: "Chapters" }).getByRole("button");
/** The icon that the play button shows: "pause" while the viewer wants playback. */
const pauseIcon = () => page.locator("main .play .icon-pause");
const playIcon = () => page.locator("main .play .icon-play");
const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);

/** The start of chapter `index`, in seconds: from its tick on the seek bar, to the millisecond (the tick is a CSS percentage, with a float error). */
const start = async (index: number): Promise<number> => {
  if (index === 0) return 0;
  const seconds = await page.evaluate((at) => {
    const seek = document.querySelector<HTMLInputElement>(".seek");
    const tick = document.querySelectorAll<HTMLElement>(".ticks span")[at - 1];
    if (!seek || !tick) throw new Error("no tick for the chapter");
    return (Number.parseFloat(tick.style.left) / 100) * Number(seek.max);
  }, index);
  return Math.round(seconds * 1000) / 1000;
};

/** Seeks to `seconds`, as the viewer does when they let go of the seek bar. */
const seek = async (seconds: number): Promise<void> => {
  await page.evaluate((to) => {
    const bar = document.querySelector<HTMLInputElement>(".seek");
    if (!bar) throw new Error("no seek bar");
    bar.value = String(to);
    bar.dispatchEvent(new Event("change", { bubbles: true }));
  }, seconds);
};

/** From now on, records if the indicator or a ring shows (`window.sawLoading`). */
const watch = async (): Promise<void> => {
  await page.evaluate(() => {
    window.sawLoading = false;
    const root = document.querySelector("main");
    if (!root) throw new Error("no player");
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- Playwright serializes this callback into the page: it can use nothing outside it
    const look = (): void => {
      if (document.querySelector("main .busy")?.textContent || document.querySelector("main [aria-busy='true']")) {
        window.sawLoading = true;
      }
    };
    new MutationObserver(look).observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["aria-busy"],
    });
    look();
  });
};
const sawLoading = (): Promise<boolean> => page.evaluate(() => window.sawLoading);

/** The count of the sounds that the page started. */
const sounds = (): Promise<number> => page.evaluate(() => window.sounds.length);

/** Waits until a sound after the first `count` sounds plays: its start time has come. */
const soundPlays = async (count: number): Promise<void> => {
  await page.waitForFunction(
    (n) => window.sounds.length > n && window.performance.now() >= (window.sounds[n] ?? Infinity),
    count,
    { timeout: 60_000, polling: 50 },
  );
};

/** The build of the chapters around the position is done: the narrator is idle. */
const built = () => expect(main()).toHaveAttribute("data-build", "done", { timeout: 60_000 });

/** No indicator and no ring now. */
const noLoading = async (): Promise<void> => {
  await expect(indicator()).toBeEmpty({ timeout: 2_000 });
  await expect(rings()).toHaveCount(0, { timeout: 2_000 });
};

/** Does `act` with the narrator held: the indicator and the ring on chapter `chapter` show, and the
 * play button shows "pause". Then the narrator answers: when the sound starts, the indicator and
 * the ring are gone. With `busy`, the narrator answers only the speeches that the chapter waits
 * for, and holds the next ones: it stays busy. */
const waitsThenPlays = async (chapter: number, act: () => Promise<void>, busy = false): Promise<void> => {
  if (!gate) hold();
  const before = await sounds();
  await act();
  await expect(indicator()).toHaveText(WAITS);
  await expect(rings()).toHaveCount(1);
  await expect(chapters().nth(chapter)).toHaveAttribute("aria-busy", "true");
  await expect(pauseIcon()).toBeVisible();
  if (busy) {
    await expect
      .poll(
        async () => {
          answerHeld();
          return (await sounds()) > before;
        },
        { timeout: 30_000 },
      )
      .toBe(true);
  } else release();
  await soundPlays(before);
  await noLoading();
  await expect(main()).toHaveAttribute("data-playback", "playing");
  await expect(pauseIcon()).toBeVisible();
};

/** A click on `VIDEO` with the narrator held after its title: the title card plays at once, and
 * 2 s before its end the player holds for chapter 1 (#1022), with the ring on chapter 1. Then the
 * narrator answers. */
const firstPlay = async (): Promise<void> => {
  const before = await sounds();
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  await soundPlays(before);
  await expect(indicator()).toHaveText(WAITS, { timeout: 15_000 });
  await waitsThenPlays(1, () => Promise.resolve());
};

/** Does `act` on a part that is ready: the sound starts, and the indicator never shows. */
const playsAtOnce = async (act: () => Promise<void>): Promise<void> => {
  await watch();
  const before = await sounds();
  await act();
  await soundPlays(before);
  await expect(main()).toHaveAttribute("data-playback", "playing");
  await expect(pauseIcon()).toBeVisible();
  expect(await sawLoading(), "the indicator showed with no wait").toBe(false);
};

test("the first play from the start: no indicator while paused; the title card plays at once; the indicator and the ring show chapter 1 while the build waits, and goes when the sound starts", async () => {
  // The narrator holds every speech but the title from the start (`beforeAll`): only the title card
  // is ready.
  await expect(page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator("#splash")).toBeHidden({ timeout: 60_000 });
  await expect(indicator()).toBeEmpty();
  // Chapter 1 has no drawing: 2 s before the end of the title card, the player holds.
  await firstPlay();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(0.3);
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a click on a ready chapter (the next one) plays at once, with no indicator", async () => {
  await built();
  await playsAtOnce(async () => {
    await chapters().nth(1).click();
  });
  // The seek bar shows the position of the last frame, and the sound can start in less than one
  // frame after the click.
  const at = await start(1);
  await expect.poll(position).toBeGreaterThanOrEqual(at);
});

test("a click on a new chapter: the indicator shows while it is made, a pause hides it, and it goes when the sound starts", async () => {
  await built();
  // Chapter 3 is outside the chapters that the build made: its clocks, its drawing and its sound
  // must be made. The narrator holds its speech.
  hold();
  await chapters().nth(3).click();
  await expect(indicator()).toHaveText(WAITS);
  await expect(chapters().nth(3)).toHaveAttribute("aria-busy", "true");
  // A pause during the wait: the indicator and the ring go at once, and the button shows "play".
  await press(page.locator("main .play"));
  await expect(main()).toHaveAttribute("data-playback", "paused");
  await noLoading();
  await expect(playIcon()).toBeVisible();
  // A play: the wait goes on, and the indicator shows again. Then the narrator answers, and stays
  // busy after the sound starts: it holds the next speech of the build.
  await waitsThenPlays(
    3,
    async () => {
      await press(page.locator("main .play"));
    },
    true,
  );
});

test("a click on a chapter seen before while the narrator is busy: the build makes its speech again, and the indicator goes when the sound starts", async () => {
  // The narrator holds each speech (the test before leaves it busy).
  if (!gate) hold();
  const before = spoken.length;
  const count = await sounds();
  // Chapter 0 is outside the part that the build keeps (30 s before the position to 60 s after
  // it): it kept only the clocks of its cues. Its speech is made again, so the player waits, and
  // the narrator holds that speech.
  await chapters().nth(0).click();
  await expect(indicator()).toHaveText(WAITS);
  await expect.poll(() => gate?.waiting ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
  release();
  await soundPlays(count);
  await noLoading();
  await expect(main()).toHaveAttribute("data-playback", "playing");
  await built();
  // The title of the video is spoken again.
  expect(spoken.slice(before)).toContain(spoken[0]);
});

test("a seek inside a chapter plays at once; at the end of the chapter the next one starts, with no indicator", async () => {
  await built();
  const next = await start(1);
  // 1 s before the end of chapter 0: its last cue is ready, and so is chapter 1.
  await playsAtOnce(async () => {
    await seek(next - 1);
  });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(next + 0.3);
  // Chapter 1 shows and plays, and the indicator never showed.
  await expect(page.locator(".stage > canvas[data-index]:not([hidden])")).toHaveAttribute("data-index", "1");
  expect(await sawLoading(), "the indicator showed at the end of a chapter").toBe(false);
  await expect(main()).toHaveAttribute("data-playback", "playing");
});

test("pause and resume: no indicator while paused, and none when the sound starts again", async () => {
  await built();
  await watch();
  await press(page.locator("main .play"));
  await expect(main()).toHaveAttribute("data-playback", "paused");
  await expect(playIcon()).toBeVisible();
  const at = await position();
  // The clock holds while paused: two animation frames later, the position is the same.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  expect(await position()).toBe(at);
  expect(await sawLoading(), "the indicator showed while paused").toBe(false);
  await playsAtOnce(async () => {
    await press(page.locator("main .play"));
  });
});

test("the end of the video: playback ends, and no indicator shows", async () => {
  // The last chapter plays and is ready (the click may wait: its sound can be missing).
  const last = (await chapters().count()) - 1;
  const count = await sounds();
  await chapters().nth(last).click();
  await soundPlays(count);
  await noLoading();
  await built();
  const end = Number(await page.getByRole("slider", { name: "Seek" }).getAttribute("max"));
  await watch();
  await seek(end - 1);
  await expect(main()).toHaveAttribute("data-playback", "ended", { timeout: 30_000 });
  await expect(playIcon()).toBeVisible();
  await noLoading();
  expect(await sawLoading(), "the indicator showed at the end of the video").toBe(false);
});

test("a reload: the page opens paused with no indicator, and plays again", async () => {
  // The narrator holds each speech of the new page but its first (the title).
  hold();
  asked = 0;
  await page.reload();
  await expect(page.locator("#splash")).toBeHidden({ timeout: 60_000 });
  await expect(main()).not.toHaveAttribute("data-playback", /playing|starting/);
  await expect(indicator()).toBeEmpty();
  await expect(rings()).toHaveCount(0);
  await firstPlay();
});

test("an error of the narrator during a wait: the error screen shows, with no indicator, Copy puts the bug report on the clipboard, and Reload opens the page again", async () => {
  await built();
  hold();
  failure = "The narrator failed.";
  const last = (await chapters().count()) - 1;
  await chapters().nth(last).click();
  await expect(indicator()).toHaveText(WAITS);
  release();
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 30_000 });
  await expect(screen).toContainText("The narrator failed.");
  await expect(page.getByRole("status").filter({ hasText: WAITS })).toHaveCount(0);
  // The report is in a closed block, and the button copies it. The test keeps what the page
  // writes to the clipboard: a headless browser may refuse to read the clipboard back.
  await expect(screen.locator("details.report")).not.toHaveAttribute("open");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          Reflect.set(window, "copied", text);
          return Promise.resolve();
        },
      },
    });
  });
  await screen.getByRole("button", { name: "Copy a bug report" }).click();
  await expect(screen.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied: unknown = await page.evaluate(() => Reflect.get(window, "copied"));
  const browser = await page.evaluate(() => navigator.userAgent);
  expect(copied).toContain("## aula bug report");
  expect(copied).toMatch(/^- aula: aula v\d+\.\d+\.\d+/m);
  expect(copied).toContain(`- page: ${page.url()}`);
  expect(copied).toMatch(/^- voice: .+ \(setting: /m);
  expect(copied).toContain(`- browser: ${browser}`);
  expect(copied).toContain("The narrator failed.");
  await expect(screen.locator("details.report pre")).toContainText("The narrator failed.");
  failure = null;
  asked = 0;
  await screen.getByRole("button", { name: "Reload" }).click();
  await expect(page.locator("#splash")).toBeHidden({ timeout: 60_000 });
  await expect(main()).toBeVisible();
  await expect(indicator()).toBeEmpty();
});

test("a slow network: every file comes 300 ms late; the video plays, and the indicator goes when the sound starts", async ({
  browser,
}) => {
  await using slow = await newHostedPage(browser);
  await open(slow);
  await slow.route("**/*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await slow.goto("/");
  const button = slow.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO });
  await expect(button).toBeVisible({ timeout: 60_000 });
  await button.click();
  await slow.waitForFunction(
    () => window.sounds.length > 0 && window.performance.now() >= (window.sounds[0] ?? 0),
    null,
    {
      timeout: 60_000,
      polling: 50,
    },
  );
  await expect(slow.locator("main")).toHaveAttribute("data-playback", "playing");
  await expect(slow.locator("main .player .busy")).toBeEmpty({ timeout: 2_000 });
  await expect(slow.locator('main .chapters button[aria-busy="true"]')).toHaveCount(0);
  await slow.unrouteAll({ behavior: "ignoreErrors" });
});
