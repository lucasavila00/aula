import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { newHostedPage } from "../hosts.ts";
import { controlledNarrator } from "../controlled-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The screen stays awake while a video plays (#931). The player plays its sound with Web Audio and
// draws on a canvas, so the page holds a screen wake lock (the Screen Wake Lock API) while the
// viewer wants playback. The page is the site of the examples (`aula site examples`), with the
// real build worker and a fake narrator that answers at once (controlled-narrator.ts).
//
// The test puts a stub in place of `navigator.wakeLock`: it counts the requests and the locks
// that are held. It can hide and show the page, as a browser does: a hidden page gets no lock,
// and the browser releases each lock when the page is hidden.

declare global {
  interface Window {
    /** The stub of the Screen Wake Lock API: the count of requests, of the locks that the page
     * holds now, and the controls of the page's visibility. */
    wake: { requests: number; held: number; hide(): void; show(): void };
  }
}

test.describe.configure({ mode: "serial" });

const VIDEO = "Equity Formula";

/** Opens the site in `target` with the fake narrator. With `api`, the page has the stub of the
 * Screen Wake Lock API; without, it has no `navigator.wakeLock`. */
const open = async (target: Page, api: boolean): Promise<void> => {
  await target.exposeFunction("narrate", (words: string[]) => {
    const times = words.map((word, i) => ({ text: word, start: i * 0.3, end: i * 0.3 + 0.25 }));
    return { words: times, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await fakeNarrator(target, controlledNarrator);
  await target.addInitScript((withApi: boolean) => {
    if (!withApi) {
      Object.defineProperty(Navigator.prototype, "wakeLock", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "wakeLock", { value: undefined, configurable: true });
      return;
    }
    let hidden = false;
    /** A lock of the stub: `release` (by the page or by the browser) ends it, one time. */
    class Sentinel extends EventTarget {
      released = false;
      readonly type = "screen";
      onrelease = null;
      release(): Promise<void> {
        if (!this.released) {
          this.released = true;
          locks.delete(this);
          window.wake.held = locks.size;
          this.dispatchEvent(new Event("release"));
        }
        return Promise.resolve();
      }
    }
    const locks = new Set<Sentinel>();
    Object.defineProperty(document, "visibilityState", { get: () => (hidden ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { get: () => hidden });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: (type: string): Promise<Sentinel> => {
          window.wake.requests++;
          if (type !== "screen" || hidden) {
            return Promise.reject(new DOMException("The page is not visible.", "NotAllowedError"));
          }
          const sentinel = new Sentinel();
          locks.add(sentinel);
          window.wake.held = locks.size;
          return Promise.resolve(sentinel);
        },
      },
    });
    window.wake = {
      requests: 0,
      held: 0,
      hide: () => {
        hidden = true;
        // The browser releases each lock of a hidden page.
        for (const lock of locks) void lock.release();
        document.dispatchEvent(new Event("visibilitychange"));
      },
      show: () => {
        hidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
      },
    };
  }, api);
  await target.goto("/");
  await expect(target.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO })).toBeVisible({
    timeout: 60_000,
  });
  await expect(target.locator("#splash")).toBeHidden({ timeout: 60_000 });
};

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await newHostedPage(browser);
  await open(page, true);
});

test.afterAll(async () => {
  await page.close();
});

const main = () => page.locator("main");
const playButton = () => page.locator("main .play");
const requests = (): Promise<number> => page.evaluate(() => window.wake.requests);
const held = (): Promise<number> => page.evaluate(() => window.wake.held);

/** The page plays: its state is `playing`. */
const playing = () => expect(main()).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });

test("play takes one lock, and pause releases it", async () => {
  expect(await held(), "a paused video holds no lock").toBe(0);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  await playing();
  await expect.poll(held).toBe(1);
  expect(await requests()).toBe(1);
  await press(playButton());
  await expect(main()).toHaveAttribute("data-playback", "paused");
  await expect.poll(held).toBe(0);
  expect(await requests()).toBe(1);
});

test("a page that is hidden and shown again takes a new lock while it plays, and none while it is paused", async () => {
  await press(playButton());
  await playing();
  await expect.poll(held).toBe(1);
  const before = await requests();
  // The browser releases the lock of a hidden page.
  await page.evaluate(() => {
    window.wake.hide();
  });
  expect(await held()).toBe(0);
  await page.evaluate(() => {
    window.wake.show();
  });
  await expect.poll(held).toBe(1);
  expect(await requests()).toBe(before + 1);
  // Paused: the page takes no lock when it is shown again.
  await press(playButton());
  await expect(main()).toHaveAttribute("data-playback", "paused");
  await expect.poll(held).toBe(0);
  await page.evaluate(() => {
    window.wake.hide();
  });
  await page.evaluate(() => {
    window.wake.show();
  });
  // Two animation frames: the player had time to act on the change.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  expect(await held()).toBe(0);
  expect(await requests()).toBe(before + 1);
});

test("the end of the video releases the lock", async () => {
  await expect(main()).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await press(playButton());
  await playing();
  await expect.poll(held).toBe(1);
  const end = Number(await page.getByRole("slider", { name: "Seek" }).getAttribute("max"));
  // Seek to 1 second before the end, as the viewer does when they let go of the seek bar.
  await page.evaluate((to) => {
    const bar = document.querySelector<HTMLInputElement>(".seek");
    if (!bar) throw new Error("no seek bar");
    bar.value = String(to);
    bar.dispatchEvent(new Event("change", { bubbles: true }));
  }, end - 1);
  await expect(main()).toHaveAttribute("data-playback", "ended", { timeout: 30_000 });
  await expect.poll(held).toBe(0);
});

test("with no Screen Wake Lock API, play and pause work, and nothing is thrown", async ({ browser }) => {
  await using bare = await newHostedPage(browser);
  const errors: string[] = [];
  bare.on("pageerror", (error) => errors.push(error.message));
  await open(bare, false);
  expect(await bare.evaluate(() => navigator.wakeLock)).toBeUndefined();
  await bare.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  await expect(bare.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await press(bare.locator("main .play"));
  await expect(bare.locator("main")).toHaveAttribute("data-playback", "paused");
  await expect(bare.getByRole("alert")).toBeHidden();
  expect(errors).toEqual([]);
});
