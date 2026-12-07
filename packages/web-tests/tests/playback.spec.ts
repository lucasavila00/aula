import { expect, test, type Page } from "@playwright/test";

import { controlledNarrator } from "../controlled-narrator.ts";

// Each path of the player, as a viewer sees it (#773): the first play, a click on a ready chapter,
// on a chapter seen before, on a new chapter, a click while the narrator is busy, pause and resume,
// a seek, the end of a chapter and of the video, a reload, an error and a slow network. The page is
// the site of the examples (`aula site examples`), with the real build worker and a fake narrator
// that the test controls (controlled-narrator.ts): it can hold each speech, as a slow narrator.
//
// At each step, the test checks what the viewer sees: the loading indicator on the player (the
// status line "Loading…"), the ring on the chapter that loads (`aria-busy` on its button), and the
// icon of the play button. The rules (#764, #771):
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

/** While set, the narrator fails each speech with this error. */
let failure: string | null = null;

/** Sets up `target`: the fake narrator answers from the state of this module. */
const open = async (target: Page): Promise<void> => {
  await target.exposeFunction("narrate", async (words: string[]) => {
    const held = gate;
    if (held) {
      held.waiting++;
      await held.released;
    }
    if (failure !== null) return { error: failure };
    spoken.push(words.join(" "));
    const times = words.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
    return { words: times, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await target.addInitScript(controlledNarrator);
};

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await open(page);
  await page.goto("/");
});

test.afterAll(async () => {
  release();
  await page.close();
});

test.afterEach(() => {
  // A failed step must not leave the narrator held for the next one.
  release();
  failure = null;
});

const main = () => page.locator("main");
const indicator = () => page.locator("main .stage").getByRole("status");
const rings = () => page.locator('main .chapters button[aria-busy="true"]');
const chapters = () => page.getByRole("list", { name: "Chapters" }).getByRole("button");
/** The icon that the play button shows: "pause" while the viewer wants playback. */
const pauseIcon = () => page.locator("main .play .icon-pause");
const playIcon = () => page.locator("main .play .icon-play");
const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);

/** The start of chapter `index`, in seconds: from its tick on the seek bar. */
const start = async (index: number): Promise<number> => {
  if (index === 0) return 0;
  return page.evaluate((at) => {
    const seek = document.querySelector<HTMLInputElement>(".seek");
    const tick = document.querySelectorAll<HTMLElement>(".ticks span")[at - 1];
    if (!seek || !tick) throw new Error("no tick for the chapter");
    return (Number.parseFloat(tick.style.left) / 100) * Number(seek.max);
  }, index);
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
 * the ring are gone. */
const waitsThenPlays = async (chapter: number, act: () => Promise<void>): Promise<void> => {
  if (!gate) hold();
  const before = await sounds();
  await act();
  await expect(indicator()).toHaveText("Loading…");
  await expect(rings()).toHaveCount(1);
  await expect(chapters().nth(chapter)).toHaveAttribute("aria-busy", "true");
  await expect(pauseIcon()).toBeVisible();
  release();
  await soundPlays(before);
  await noLoading();
  await expect(main()).toHaveAttribute("data-playback", "playing");
  await expect(pauseIcon()).toBeVisible();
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

test("1. the first play from the start: no indicator while paused; it shows while the build waits, and goes when the sound starts", async () => {
  // The narrator holds every speech from the start: the first cue has no sound.
  hold();
  await expect(page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator("#splash")).toBeHidden({ timeout: 60_000 });
  await expect(indicator()).toBeEmpty();
  await waitsThenPlays(0, async () => {
    await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(0.3);
  await expect(page.getByRole("alert")).toBeHidden();
});

test("2. a click on a ready chapter (the next one) plays at once, with no indicator", async () => {
  await built();
  await playsAtOnce(async () => {
    await chapters().nth(1).click();
  });
  expect(await position()).toBeGreaterThanOrEqual(await start(1));
});

test("7, 8. a seek inside a chapter plays at once; at the end of the chapter the next one starts, with no indicator", async () => {
  await built();
  const next = await start(2);
  // 1 s before the end of chapter 1: its last cue is ready, and so is chapter 2.
  await playsAtOnce(async () => {
    await seek(next - 1);
  });
  const before = await sounds();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(next + 0.3);
  // The sound of chapter 2 started, and the indicator never showed.
  expect(await sounds()).toBeGreaterThan(before);
  expect(await sawLoading(), "the indicator showed at the end of a chapter").toBe(false);
  await expect(main()).toHaveAttribute("data-playback", "playing");
});

test("3. a click on a chapter seen before draws it again, speaks nothing, and the indicator goes when the sound starts", async () => {
  await built();
  const before = spoken.length;
  const count = await sounds();
  // Chapter 0 is outside the chapters that the build keeps: its drawing is made again. The wait
  // can be short or not: the indicator may show, but it must go when the sound starts.
  await chapters().nth(0).click();
  await soundPlays(count);
  await noLoading();
  await expect(main()).toHaveAttribute("data-playback", "playing");
  expect(spoken.length, "a chapter seen before is not spoken again").toBe(before);
});

test("4. a click on a new chapter: the indicator shows while it is made, and goes when the sound starts", async () => {
  await built();
  await waitsThenPlays(2, async () => {
    await chapters().nth(2).click();
  });
});

test("5. a click while the narrator is busy with another chapter: the indicator shows, a pause hides it, and it goes when the sound starts", async () => {
  // The narrator holds the next speech of the build: a cue of chapter 2 or 3.
  hold();
  await expect.poll(() => gate?.waiting, { timeout: 30_000 }).toBeGreaterThan(0);
  const last = (await chapters().count()) - 1;
  const before = await sounds();
  await chapters().nth(last).click();
  await expect(indicator()).toHaveText("Loading…");
  await expect(chapters().nth(last)).toHaveAttribute("aria-busy", "true");
  // 6. A pause during the wait: the indicator and the ring go at once.
  await page.locator("main .play").click();
  await expect(main()).toHaveAttribute("data-playback", "paused");
  await noLoading();
  await expect(playIcon()).toBeVisible();
  release();
  await built();
  await expect(indicator()).toBeEmpty();
  // A play after the wait: the chapter is ready, so it plays at once.
  await playsAtOnce(async () => {
    await page.locator("main .play").click();
  });
  expect(await sounds()).toBeGreaterThan(before);
  expect(await position()).toBeGreaterThanOrEqual(await start(last));
});

test("6. pause and resume: no indicator while paused, and none when the sound starts again", async () => {
  await built();
  await watch();
  await page.locator("main .play").click();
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
    await page.locator("main .play").click();
  });
});

test("8. the end of the video: playback ends, and no indicator shows", async () => {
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
  await page.reload();
  await expect(page.locator("#splash")).toBeHidden({ timeout: 60_000 });
  await expect(main()).toHaveAttribute("data-playback", /paused|idle/);
  await expect(indicator()).toBeEmpty();
  await expect(rings()).toHaveCount(0);
  await waitsThenPlays(0, async () => {
    hold();
    await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  });
});

test("an error of the narrator during a wait: the error screen shows, with no indicator, and Reload opens the page again", async () => {
  await built();
  hold();
  failure = "The narrator failed.";
  const last = (await chapters().count()) - 1;
  await chapters().nth(last).click();
  await expect(indicator()).toHaveText("Loading…");
  release();
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 30_000 });
  await expect(screen).toContainText("The narrator failed.");
  await expect(page.getByRole("status").filter({ hasText: "Loading…" })).toHaveCount(0);
  failure = null;
  await screen.getByRole("button", { name: "Reload" }).click();
  await expect(page.locator("#splash")).toBeHidden({ timeout: 60_000 });
  await expect(main()).toBeVisible();
  await expect(indicator()).toBeEmpty();
});

test("a slow network: every file comes 300 ms late; the video plays, and the indicator goes when the sound starts", async ({
  browser,
}) => {
  const slow = await browser.newPage();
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
  await expect(slow.locator("main .stage").getByRole("status")).toBeEmpty({ timeout: 2_000 });
  await expect(slow.locator('main .chapters button[aria-busy="true"]')).toHaveCount(0);
  await slow.unrouteAll({ behavior: "ignoreErrors" });
  await slow.close();
});
