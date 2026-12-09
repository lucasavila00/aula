import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import type { Page, Route } from "@playwright/test";

import { expect, test } from "../test.ts";
import { assetUrl, SITE_ASSETS } from "../../aula-narration/src/assets.ts";
import { AULA_VOICE_WEIGHTS } from "../../aula-narration/src/aula-voice.ts";
import { EXAMPLES } from "../examples.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// What only `aula web` does (ADR 04): its live edits and its offline assets. One build of the first
// example project, from scratch, in the page, which narrates with the aula-voice worker, with its
// weight file from the server (`GET /aula-assets/<sha256>/aula-voice.avw`, from the CLI's asset
// cache, which CI keeps). The server does no narration. shared.spec.ts tests what `aula web` and
// `aula site` share.
/** The path of the weight file on the server of `aula web`. */
const SERVER_WEIGHTS_PATH = assetUrl(`/${SITE_ASSETS}`, AULA_VOICE_WEIGHTS);

declare global {
  interface Window {
    /** The text of each request of the build worker to the narrator worker (its words, joined
     * with one space), in order. */
    spokenTexts: string[];
  }
}

test.describe.configure({ mode: "serial" });

const [first] = EXAMPLES;
if (!first) throw new Error("no example project");
const { title } = first;
let page: Page;
/** All request pathnames issued by `page` across cold load, playback, and live edits. */
const requestedPaths: string[] = [];

/** The requests of the weight file of `page`. */
let weightRequests = 0;
/** Holds the weight file of `page` until the seek test releases it: so the narrator is not ready,
 * and the seek comes before the narration. */
const weightsHeld = Promise.withResolvers<void>();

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
    real.addEventListener("message", (event: MessageEvent<{ samples?: Float32Array }>) => {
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

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("request", (request) => {
    requestedPaths.push(new URL(request.url()).pathname);
  });
  await fakeNarrator(page, recordSpeech);
  await page.route(`**${SERVER_WEIGHTS_PATH}`, async (route: Route) => {
    weightRequests++;
    await weightsHeld.promise;
    await route.continue();
  });
  await page.goto("/");
});

test.afterAll(async () => {
  await page.close();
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

test("the page narrates with the aula-voice worker, and gets its weight file from the server", async ({ browser }) => {
  // A page of its own: its weight file waits until the test releases it.
  await using other = await browser.newPage();
  const held = Promise.withResolvers<void>();
  const asked: string[] = [];
  await other.route(`**${SERVER_WEIGHTS_PATH}`, async (route) => {
    asked.push(new URL(route.request().url()).pathname);
    await held.promise;
    await route.continue();
  });
  await other.goto("/");
  // The build waits for the narrator, which waits for its download (33.5 MB). The splash says so.
  await expect.poll(() => asked, { timeout: 60_000 }).toEqual([SERVER_WEIGHTS_PATH]);
  await expect(other.locator("#splash .splash-status")).toHaveText("Loading the voice…");
  await expect(other.locator("#splash")).not.toHaveAttribute("data-state", "done");
  held.resolve();
  // The first picture needs the narrator's clock: the splash goes with it.
  await expect(other.locator("#splash")).toBeHidden({ timeout: 3 * 60_000 });
  await other.locator("nav ol button", { hasText: title }).first().click();
  // Then the narrator loads, the page narrates the cues and plays.
  const seek = other.getByRole("slider", { name: "Seek" });
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 3 * 60_000 }).toBeGreaterThan(0.5);
  await other.unrouteAll({ behavior: "ignoreErrors" });
});

test("the server serves the weight file of the asset cache, and has no narration routes", async ({ request }) => {
  // The CLI's npm package carries the build of the app (aula-cli-src/web/site/): no model file.
  const assets = readdirSync(new URL("../../aula-cli-src/web/site/assets/", import.meta.url));
  expect(assets.filter((name) => /\.(avw|safetensors|onnx)$/.test(name))).toEqual([]);
  const response = await request.get(SERVER_WEIGHTS_PATH);
  expect(response.status()).toBe(200);
  const body = await response.body();
  expect(body.length).toBe(AULA_VOICE_WEIGHTS.bytes);
  expect(createHash("sha256").update(body).digest("hex")).toBe(AULA_VOICE_WEIGHTS.sha256);
  for (const route of ["/speak", "/time"]) {
    expect((await request.post(route, { data: { text: "A bank." } })).status()).toBe(404);
  }
});

test("one click plays; a seek into an unbuilt chapter builds and plays it", async () => {
  // The weight file is held: the splash covers the page, and says so, until it comes.
  await expect(page.locator("#splash .splash-status")).toHaveText("Loading the voice…");
  expect(weightRequests).toBe(1);
  weightsHeld.resolve();
  await expect(page.locator("#splash")).toBeHidden({ timeout: 3 * 60_000 });
  // The first picture shows; the rest of the video is not narrated yet, and the seek comes first.
  await page.locator("nav ol button", { hasText: title }).first().click();
  // The chapters show at once, with estimated times; seek into the last one.
  await expect(chapters()).not.toHaveCount(0);
  const target = (await chapters().count()) - 1;
  expect(target).toBeGreaterThan(0);
  await chapters().nth(target).click();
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
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator("main")).not.toContainText(/Built|Narrating|\d+ chapters?\b|\d+ of \d+/i);
  // The next video of the list: a button names it, and it does not start alone.
  await expect(page.locator("main button.next")).toHaveText(/^Next: \d+\. Two Columns \(draft\)$/);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended");
});

// The chapter of the first example's chapter 1, and the kit's palette (a linked package).
const CHAPTER = new URL("../../../examples/two-columns/a-bank-in-two-columns.ts", import.meta.url);
const PALETTE = new URL("../../example-kit/palette.ts", import.meta.url);

/** Replaces `from` with `to` in `file`; returns the old text. */
const edit = async (file: URL, from: string, to: string): Promise<string> => {
  const source = await readFile(file, "utf8");
  expect(source).toContain(from);
  await writeFile(file, source.replace(from, to));
  return source;
};

test("an edit: the page builds the changed chapter again and shows it without a reload", async () => {
  // A reload of the page would lose this mark.
  await page.evaluate("document.body.dataset.mark = 'same page'");
  // The build makes only the chapters near the position: chapter 1 comes into the window, and the
  // narrator speaks it again (the video ended, so its speech was dropped).
  await chapters().nth(1).click();
  await page.locator("main .play").click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "paused");
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  const pictures = (await scenes()).length;
  expect(await spoken()).not.toEqual([]);
  const source = await edit(CHAPTER, 'heading: "A bank in two columns"', 'heading: "A bank in two columns, edited"');
  try {
    await expect(chapters().nth(1)).toContainText("edited", { timeout: 60_000 });
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
    // The build keeps the speech of the cues: only the changed heading is spoken again.
    const again = await spoken();
    expect(again.some((text) => text.includes("A bank in two columns, edited"))).toBe(true);
    expect(again.some((text) => text.startsWith(title))).toBe(false);
    // One scene per loaded chapter: the old scene of chapter 1 is gone.
    expect(await scenes()).toHaveLength(pictures);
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
  const source = await edit(CHAPTER, 'heading: "A bank in two columns"', 'heading: "A bank in two columns",,');
  try {
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("could not be built", { timeout: 60_000 });
    await expect(alert).toContainText(/error: [\s\S]*--> \S*a-bank-in-two-columns\.ts:\d+:\d+/);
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
    // The paragraph row, and its long say.
    await expect(alert).toContainText(/--> \S*a-bank-in-two-columns\.ts:22:\d+/);
    await expect(alert).toContainText(/its longest say: \S*a-bank-in-two-columns\.ts:28:\d+/);
    await expect(page.locator("main")).toHaveAttribute("data-build", "failed");
  } finally {
    await writeFile(CHAPTER, source);
  }
  await expect(page.getByRole("alert")).toBeHidden({ timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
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

test("an error thrown in a build step stops the app with the error screen and its place", async ({ browser }) => {
  // A page of its own, where the build worker cannot ask the narrator for a cue: it posts each
  // request on a port. Its narrator worker is a fake that does nothing.
  await using other = await browser.newPage();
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
  // With no `postMessage` on the ports, the build worker's code throws. The page builds the first
  // video when it opens: its first cue throws, with no click.
  // The build and the render start when the page opens.
  await expect.poll(() => changed.length, { timeout: 60_000 }).toBe(2);
  await Promise.all(changed);
  engine.resolve();
  const screen = await crashScreen(other, "postMessage is not a function");
  await expect(screen.locator(".place")).toHaveText(/^at \S+:\d+:\d+$/);
  await expect(screen.locator(".stack")).toContainText(/assets\/\S+\.js:\d+:\d+/);
});

test("cold load, playback, and live edits never fetch esbuild or raw .ts sources", () => {
  expect(requestedPaths).toContain("/bundle.json");
  expect(requestedPaths.filter((p) => /esbuild/i.test(p))).toEqual([]);
  expect(requestedPaths.filter((p) => p.endsWith(".ts"))).toEqual([]);
  expect(requestedPaths.filter((p) => p === "/name" || p.startsWith("/folders"))).toEqual([]);
});
