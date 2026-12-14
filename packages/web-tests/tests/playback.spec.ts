import type { Page } from "@playwright/test";

import { chaptersTab, test, videosTab } from "../test.ts";
import { expect } from "@playwright/test";
import { newHostedPage } from "../hosts.ts";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The paths of the player that need the real build worker and audio, as a viewer sees them (#773):
// the first play, a reload, an error and a slow network. The other paths (a click on a chapter, a
// pause, a seek, the end) are rules of the player: player.test.ts and playback.test.ts check them,
// and view.dom.test.ts checks the render of the indicator and the ring. The page is
// the site of the fixtures (`aula site fixtures`), with the real build worker and a fake narrator
// that the test controls (controlled-narrator.ts): it can hold each speech, as a slow narrator.
//
// At each step, the test checks what the viewer sees: the loading indicator on the player (a
// status line that names what the player waits for, with "…"), the ring on the chapter that loads (`aria-busy` on its
// button), and the icon of the play button (#764, #771).
//
// The test knows that the sound started from the page (each sound that the page starts), and that
// the build is ready from `data-build`: it uses no fixed sleeps.

test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");

test.describe.configure({ mode: "serial" });

const VIDEO = "Bank Funding and Solvency";

let page: Page;

/** While set, the narrator holds each speech until the test releases it. */
let gate: { released: Promise<void>; release: () => void } | null | undefined = null;
const hold = (): void => {
  const { promise, resolve } = Promise.withResolvers<void>();
  gate = { released: promise, release: resolve };
};
const release = (): void => {
  gate?.release();
  gate = null;
};

/** The count of the speeches that the page asked for since it loaded. */
let asked = 0;

/** While set, the narrator fails each speech with this error. */
let failure: string | null | undefined = null;

/** Sets up `target`: the fake narrator answers from the state of this module. */
const open = async (target: Page): Promise<void> => {
  await target.exposeFunction("narrate", async (words: string[]) => {
    // The first speech of a page is never held: the splash ends when the first video is drawn,
    // and the clock of a cue is its speech. It is the title of `VIDEO`, the first video of the list.
    const held = asked++ === 0 ? null : gate;
    if (held) await held.released;
    if (failure != null) return { error: failure };
    const times = words.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
    return { words: times, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await fakeNarrator(target, controlledNarrator, 0);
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
  // In the browsers this file skips, the page was never opened.
  await page?.close();
});

test.afterEach(() => {
  const info = test.info();
  // A failed step must not leave the narrator held for the next one.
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
const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);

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
  await expect(indicator()).toHaveText(WAITS);
  await expect(rings()).toHaveCount(1);
  await expect(chapters().nth(chapter)).toHaveAttribute("aria-busy", "true");
  await expect(pauseIcon()).toBeVisible();
  release();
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
  await videosTab(page);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  // The rings are on the rows of the Chapters tab.
  await chaptersTab(page);
  await soundPlays(before);
  await expect(indicator()).toHaveText(WAITS, { timeout: 15_000 });
  await waitsThenPlays(1, () => Promise.resolve());
};

test("the first play from the start: no indicator while paused; the title card plays at once; the indicator and the ring show chapter 1 while the build waits, and goes when the sound starts", async () => {
  // The narrator holds every speech but the title from the start (`beforeAll`): only the title card
  // is ready.
  await videosTab(page);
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
  await videosTab(slow);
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
