import { readFile, writeFile } from "node:fs/promises";
import type { Page } from "@playwright/test";

import { playerChunk } from "../site-names.ts";
import { chaptersTab, videosTab } from "../test.ts";
import { expect, test } from "@playwright/test";
import { FIXTURES } from "../fixtures.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press, twiceSpeed } from "../controls.ts";

// The live edits of `aula dev` (ADR 04): the tests of node.spec.ts that write files. They write a
// broken chapter or kit file into fixtures/ (and the example kit) while the same `aula dev
// fixtures` server serves them, so they run in their own group ("edit", playwright.config.ts),
// after the node group of their browser (#1304): nothing reads that server while a file is broken.
// The other groups read built sites, not those files, and can run next to them.

declare global {
  interface Window {
    /** The text of each request of the build worker to the narrator worker (its words, joined
     * with one space), in order. */
    spokenTexts: string[];
  }
}

test.describe.configure({ mode: "serial" });

const [first] = FIXTURES;
if (!first) throw new Error("no example project");
const { title } = first;
let page: Page;

/** An init script (with `narratorSwap`, narrator-swap.ts): a relay between the build and the
 * page's real narrator, which runs each cue on the worker pool. The relay keeps the words of each
 * request (each one is a speech) in `window.spokenTexts` and passes every message on. Playwright
 * serializes the function into the page: it uses nothing from this module. */
function recordSpeech(): void {
  window.spokenTexts = [];
  window.aulaNarrator = (build, real) => {
    build.addEventListener("message", (event: MessageEvent<{ words: string[] }>) => {
      window.spokenTexts.push(event.data.words.join(" "));
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a port's postMessage has no target origin
      real.postMessage(event.data);
    });
    real.addEventListener("message", (event: MessageEvent<{ samples?: Float32Array | null | undefined }>) => {
      // A speech has its samples (transferred); an error has none.
      const { samples } = event.data;
      build.postMessage(event.data, samples ? [samples.buffer] : []);
    });
    build.start();
    real.start();
  };
}

/** The texts that the page asked the narrator to speak since the last call. */
const spoken = async (): Promise<string[]> =>
  page.evaluate(() => {
    const texts = [...window.spokenTexts];
    window.spokenTexts.length = 0;
    return texts;
  });

// The player's clock: the seek bar's value, in video seconds.
const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
const playing = () => expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
// The chapter on show: the canvas of the stage names it.
const shownIndex = () => page.locator(".stage > canvas:not([hidden])").getAttribute("data-index").then(Number);
// The loaded chapters, with the id of the scene of each ("0:1 1:4"), as the canvas marks them.
const scenes = () =>
  page
    .locator(".stage > canvas")
    .getAttribute("data-scenes")
    .then((s) => (s ?? "").split(" ").filter(Boolean));
const chapters = () => page.getByRole("list", { name: "Chapters" }).getByRole("button");

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await fakeNarrator(page, recordSpeech, 0);
  await page.goto("/two-columns/");
  // The page in the state the playback tests of node.spec.ts left it in, which the first edit
  // test starts from: the first video played to its end, with every chapter built, at 2×. The
  // same steps as those tests (seek into the last chapter, back to 0, then to the end at 2×),
  // kept as the waits they need.
  await expect(page.locator("#splash")).toBeHidden({ timeout: 3 * 60_000 });
  await videosTab(page);
  await page.locator("nav ol button", { hasText: title }).first().click();
  await chaptersTab(page);
  await expect(chapters()).not.toHaveCount(0);
  const target = (await chapters().count()) - 1;
  expect(target).toBeGreaterThan(0);
  await chapters().nth(target).click();
  await playing();
  await expect.poll(shownIndex).toBe(target);
  const before = await position();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(before + 1);
  await page.getByRole("slider", { name: "Seek" }).fill("0");
  await expect.poll(shownIndex, { timeout: 3 * 60_000 }).toBe(0);
  await playing();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(0.5);
  await twiceSpeed(page);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
});

test.afterAll(async () => {
  // A failed beforeAll opened no page.
  await page?.close();
});

// The chapter of the first example's chapter 1, and the kit's palette (a linked package).
const CHAPTER = new URL("../../../fixtures/two-columns-short/a-bank-in-two-columns.ts", import.meta.url);
const PALETTE = new URL("../../../examples/example-kit/palette.ts", import.meta.url);

/** Replaces `from` with `to` in `file`; returns the old text. */
const edit = async (file: URL, from: string, to: string): Promise<string> => {
  const source = await readFile(file, "utf8");
  expect(source).toContain(from);
  await writeFile(file, source.replace(from, to));
  return source;
};

/** The requests for a page of the site, from now: a full load, or a read of its HTML. */
const pageRequests = (from: Page): string[] => {
  const asked: string[] = [];
  from.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/")) asked.push(request.url());
  });
  return asked;
};

test("an edit: the page builds the changed chapter again and shows it without a reload", async () => {
  // A reload of the page would lose this mark.
  await page.evaluate("document.body.dataset.mark = 'same page'");
  const asked = pageRequests(page);
  // The build makes only the chapters near the position: chapter 1 comes into the window, and the
  // narrator speaks it again (the video ended, so its speech was dropped).
  await chapters().nth(1).click();
  await press(page.locator("main .play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "paused");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  const pictures = (await scenes()).length;
  expect(await spoken()).not.toEqual([]);
  const source = await edit(
    CHAPTER,
    "heading: say`A bank in two columns`",
    "heading: say`A bank in two columns, edited`",
  );
  try {
    await expect(chapters().nth(1)).toContainText("edited", { timeout: 60_000 });
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
    // The build keeps the speech of the cues: only the changed heading is spoken again.
    const again = await spoken();
    expect(again.some((text) => text.includes("A bank in two columns, edited"))).toBe(true);
    expect(again.some((text) => text.startsWith(title))).toBe(false);
    // One scene per loaded chapter: the old scene of chapter 1 is gone.
    expect(await scenes()).toHaveLength(pictures);
    // A move after the edit loads no page, and asks for none: `aula dev` has no version (ADR 43).
    // The root page gives the name of the new site list, one time for the edit.
    const views = page.getByRole("navigation", { name: "Views" });
    await views.getByRole("link", { name: "Slides" }).click();
    await expect(page).toHaveURL(/\/slides\//);
    await views.getByRole("link", { name: "Video" }).click();
    await expect(page.locator("main > .player")).toBeVisible();
    expect(asked.map((url) => new URL(url).pathname)).toEqual(["/"]);
    await expect(page.locator("body")).toHaveAttribute("data-mark", "same page");
    await expect(page.getByRole("alert")).toBeHidden();
  } finally {
    await writeFile(CHAPTER, source);
  }
  await expect(chapters().nth(1)).not.toContainText("edited", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
});

test("an edit of the kit: the chapter gets the new picture, and the narrator speaks nothing", async () => {
  const before = await scenes();
  const old = before.find((s) => s.startsWith("1:"));
  expect(old).toBeDefined();
  await spoken();
  const source = await edit(PALETTE, 'ASSET = "#52B69C"', 'ASSET = "#2E8B57"');
  try {
    // Chapter 1 gets a new scene.
    await expect.poll(async () => (await scenes()).includes(old ?? ""), { timeout: 60_000 }).toBe(false);
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
    expect(await scenes()).toHaveLength(before.length);
    expect(await spoken()).toEqual([]);
    await expect(page.locator("body")).toHaveAttribute("data-mark", "same page");
  } finally {
    await writeFile(PALETTE, source);
  }
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
});

test("an error in a chapter shows its place, and hides once the chapter is fixed", async () => {
  const source = await edit(CHAPTER, "heading: say`A bank in two columns`", "heading: say`A bank in two columns`,,");
  try {
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("could not be built", { timeout: 60_000 });
    await expect(alert).toContainText(/a-bank-in-two-columns\.ts/);
    await expect(alert).toContainText(/\d+:\d+ error\[[a-z0-9-]+\]: /);
    await expect(page.locator("main")).toHaveAttribute("data-build", "failed");
  } finally {
    await writeFile(CHAPTER, source);
  }
  await expect(page.getByRole("alert")).toBeHidden({ timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
});

test("a paragraph too long to narrate shows its place and its longest say, and hides once it is fixed", async () => {
  // 2 100 more words in the second say of the first paragraph: over the narrator's 4 096 tokens.
  const long = `say\`it owes deposits.${" and more".repeat(2100)}\`,`;
  const source = await edit(CHAPTER, "say`it owes deposits.`,", long);
  try {
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("could not be built", { timeout: 60_000 });
    await expect(alert).toContainText("this paragraph is too long to narrate");
    await expect(alert).toContainText("split this paragraph into shorter ones");
    // The paragraph row, and its long say: places in the bundle (the player maps no source map).
    await expect(alert).toContainText(/\d+:\d+ error\[limit-narration-text\]: /);
    await expect(page.locator("main")).toHaveAttribute("data-build", "failed");
  } finally {
    await writeFile(CHAPTER, source);
  }
  await expect(page.getByRole("alert")).toBeHidden({ timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
});

test("a file that is missing: the page of aula dev shows the error, does not load again and asks for no version", async ({
  browser,
}) => {
  await using context = await browser.newContext();
  const other = await context.newPage();
  await fakeNarrator(other, recordSpeech, 0);
  await other.route(`**/${playerChunk("build-task")}`, (route) => route.fulfill({ status: 404 }));
  const asked = pageRequests(other);
  await other.goto("/two-columns/");
  await expect(other.getByRole("alert")).toContainText(`${playerChunk("build-task")} did not load`, {
    timeout: 60_000,
  });
  expect(await other.locator("script[data-aula-host]").count()).toBe(0);
  expect(asked.map((url) => new URL(url).pathname)).toEqual(["/two-columns/"]);
});
