import type { Page, Route, Worker } from "@playwright/test";

import { chaptersTab, openPlaylist, playlistItems } from "../test.ts";
import { expect, test } from "@playwright/test";
import { FIXTURES } from "../fixtures.ts";
import { fakeVoice, idleVoice } from "../fake-voice.ts";
import { twiceSpeed } from "../controls.ts";
import { SITE_WEIGHTS } from "../hosts.ts";

// The first play of a video, on the site of the fixtures: the page speaks with the real voice worker, with its weight file from the site.
/** The path of the weight file on the site. */
const SERVER_WEIGHTS_PATH = `/${SITE_WEIGHTS}`;

test.describe.configure({ mode: "serial" });

const [first] = FIXTURES;
if (!first) throw new Error("no example project");
const { title } = first;
let page: Page;
/** All request pathnames issued by `page` across cold load and playback. */
const requestedPaths: string[] = [];

/** The paths of the requests of the weight file of `page`. */
const weightRequests: string[] = [];
/** Holds the weight file of `page` until the seek test releases it: so the seek comes before the speech. */
const weightsHeld = Promise.withResolvers<void>();

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("request", (request) => {
    requestedPaths.push(new URL(request.url()).pathname);
  });
  await page.route(`**${SERVER_WEIGHTS_PATH}`, async (route: Route) => {
    weightRequests.push(new URL(route.request().url()).pathname);
    await weightsHeld.promise;
    await route.continue();
  });
  await page.goto("/two-columns/");
});

test.afterAll(async () => {
  // A failed beforeAll opened no page.
  await page?.close();
});

// The player's clock: the seek bar's value, in video seconds.
const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
const playing = () => expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
// The chapter on show: the canvas of the stage names it.
const shownIndex = () => page.locator(".stage > canvas:not([hidden])").getAttribute("data-index").then(Number);
const chapters = () => page.getByRole("navigation", { name: "Chapters" }).getByRole("button");

test("one click plays; a seek into a chapter with no speech speaks and plays it", async () => {
  // The weight file is held: the first picture shows with no voice, and a click waits for the sound.
  await expect.poll(() => weightRequests, { timeout: 60_000 }).toEqual([SERVER_WEIGHTS_PATH]);
  await expect(page.locator("#splash")).toBeHidden({ timeout: 60_000 });
  await openPlaylist(page);
  await playlistItems(page).filter({ hasText: title }).first().click();
  await expect(page.locator("main .player .busy")).toHaveText("Preparing the sound of the title card…");
  // Seek into the last chapter, then the voice comes.
  await chaptersTab(page);
  await expect(chapters()).not.toHaveCount(0);
  const target = (await chapters().count()) - 1;
  expect(target).toBeGreaterThan(0);
  await chapters().nth(target).click();
  weightsHeld.resolve();
  await playing();
  await expect.poll(shownIndex).toBe(target);
  await expect(page.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "false");
  const before = await position();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(before + 1);
  await expect(page.getByRole("alert")).toBeHidden();
});

test("seeking back to 0 waits for the title, then plays it", async () => {
  await page.getByRole("slider", { name: "Seek" }).fill("0");
  await expect.poll(shownIndex, { timeout: 3 * 60_000 }).toBe(0);
  await playing();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(0.5);
});

test("a clean finish: the video plays to the end, with no build internals shown", async () => {
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-working", "false", { timeout: 3 * 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  // The player, the title of the video, the chapters and the build tag. ("Video 3 of 5" under the
  // title is the place of the video in the list.)
  for (const part of await page
    .locator("main .player, main .video-title, main .error, main .chapters, main .build-tag")
    .all())
    await expect(part).not.toContainText(/Built|Narrating|\d+ chapters?\b|\d+ of \d+/i);
});

/** The error screen of `other`: it takes the place of the whole page. */
const crashScreen = async (other: Page, message: string) => {
  const screen = other.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 3 * 60_000 });
  await expect(screen).toContainText(message);
  await expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(other.locator("main")).toHaveCount(0);
  await expect(other.locator("nav")).toHaveCount(0);
  return screen;
};

test("an error thrown in the paint worker stops the app with the error screen and its stack", async ({ browser }) => {
  // A page of its own, where the paint worker cannot answer the page: it posts the state of the video on a port.
  await using other = await browser.newPage();
  await fakeVoice(other, idleVoice, 0);
  // The page also starts the bitmap worker, and either of the two can come first.
  const isPaintWorker = (worker: Worker) => worker.url().includes("paint-worker");
  const changed = other.waitForEvent("worker", isPaintWorker).then((worker) =>
    worker.evaluate(() => {
      Object.defineProperty(MessagePort.prototype, "postMessage", { value: undefined });
    }),
  );
  // The .wasm file waits until the test changes the worker: it posts no state before it.
  const sampler = Promise.withResolvers<void>();
  await other.route("**/*.wasm", async (route) => {
    await sampler.promise;
    await route.continue();
  });
  await other.goto("/two-columns/");
  await changed;
  sampler.resolve();
  const screen = await crashScreen(other, "postMessage is not a function");
  await expect(screen.locator(".stack")).toContainText(/assets\/\S+\.js:\d+:\d+/);
  // The splash goes with the page it covered.
  await expect(other.locator("#splash")).toHaveCount(0);
  // The button loads the page again: the app is back.
  await screen.getByRole("button", { name: "Reload" }).click();
  await openPlaylist(other);
  await expect(playlistItems(other).filter({ hasText: title })).toBeVisible();
});

test("cold load and playback never fetch raw .ts sources", () => {
  expect(requestedPaths.some((p) => /^\/site-[0-9a-f]+\.json$/.test(p))).toBe(true);
  expect(requestedPaths).not.toContain("/site.json");
  expect(requestedPaths.filter((p) => p.endsWith(".ts"))).toEqual([]);
});
