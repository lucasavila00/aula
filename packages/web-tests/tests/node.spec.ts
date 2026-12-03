import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import * as fs from "node:fs/promises";
import { readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

import { createLocks } from "../../aula-cli-src/src/locks.ts";
import { AULA_VOICE_WEIGHTS, SERVER_WEIGHTS_PATH } from "../../aula-narration/src/aula-voice.ts";
import { EXAMPLES } from "../examples.ts";

// The Node build, served by `aula web`: one build of the first example project, from
// scratch, in the page, narrated by the server's own narration API (the narrator of this build).
test.describe.configure({ mode: "serial" });

const [first] = EXAMPLES;
if (!first) throw new Error("no example project");
const { title } = first;
let page: Page;

/** The texts the page asked the server to speak, in order. */
const spoken: string[] = [];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("request", (request) => {
    if (request.url().endsWith("/speak") && request.method() === "POST") {
      const body: { text: string } = request.postDataJSON();
      spoken.push(body.text);
    }
  });
  await page.goto("/");
});

test.afterAll(async () => {
  await page.close();
});

// The player's clock: the seek bar's value, in video seconds.
const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
const playing = () => expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
// The Lottie picture on show: one container per loaded chapter.
const shownIndex = () => page.locator(".stage > div:not([hidden])").getAttribute("data-index").then(Number);
const chapters = () => page.getByRole("list", { name: "Chapters" }).getByRole("button");
// Holds the host's heavy lock, with the CLI's locks (locks.ts). `locked` resolves once it is
// held; `release` frees it.
const holdHeavy = (): { locked: Promise<void>; release: () => Promise<void> } => {
  const locks = createLocks(
    {
      clock: { now: () => 0, timeout: () => new AbortController().signal },
      fs: { ...fs, existsSync },
      log: { out: () => undefined, write: () => undefined, err: () => undefined },
    },
    path.join(os.homedir(), ".cache/aula/heavy.lock"),
  );
  const held = locks.heavy();
  return {
    locked: held.then(() => undefined),
    release: async () => {
      await (
        await held
      )();
    },
  };
};

test("serves aula-voice's weight file from the model cache, and the app has no copy", async ({ request }) => {
  // The CLI's npm package carries the build of the app (aula-cli-src/web/app/): no model file.
  const assets = readdirSync(new URL("../../aula-cli-src/web/app/assets/", import.meta.url));
  expect(assets.filter((name) => /\.(avw|safetensors|onnx)$/.test(name))).toEqual([]);
  // `aula web` serves the file of its model cache (CI keeps that cache).
  const response = await request.get(SERVER_WEIGHTS_PATH);
  expect(response.status()).toBe(200);
  const body = await response.body();
  expect(body.length).toBe(AULA_VOICE_WEIGHTS.bytes);
  expect(createHash("sha256").update(body).digest("hex")).toBe(AULA_VOICE_WEIGHTS.sha256);
});

/** The name of a video's button: its number, then its title. */
const numbered = (title: string): RegExp => new RegExp(`^\\d+\\. ${title.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

test("lists the projects of the folder, numbered, then the open action", async () => {
  for (const example of EXAMPLES) {
    await expect(
      page.getByRole("list", { name: "Videos" }).getByRole("button", { name: numbered(example.title) }),
    ).toHaveCount(1);
  }
  const all = page.getByRole("list", { name: "Videos" }).getByRole("button");
  await expect(all.first()).toHaveText(/^1\. /);
  const own = page.getByRole("region", { name: "Your own video" });
  await expect(own.getByRole("button", { name: "Open a .zip file" })).toBeVisible();
  await expect(own.getByRole("button", { name: "Open a folder" })).toHaveCount(0);
});

test("the status line names the narrator's start, then each cue", async ({ browser }) => {
  // A page of its own, with a slow fake of the narration API: each answer waits until the test
  // releases it. So the server narrates nothing.
  const other = await browser.newPage();
  const held: (() => void)[] = [];
  const asked: string[] = [];
  await other.route("**/speak", async (route) => {
    const { text }: { text: string } = route.request().postDataJSON();
    asked.push(text);
    await new Promise<void>((resolve) => held.push(resolve));
    const words = [...text.matchAll(/\S+/g)].map((m, i) => ({
      text: m[0],
      char: m.index,
      start: i * 0.3,
      end: i * 0.3 + 0.25,
    }));
    const samples = Buffer.from(new Float32Array(Math.round(24_000 * 0.3 * Math.max(1, words.length))).buffer);
    await route.fulfill({ json: { sample_rate: 24_000, samples: samples.toString("base64"), words } });
  });
  await other.goto("/");
  await other.locator("nav ol button", { hasText: title }).first().click();
  const status = other.locator(".statusbar");
  // The page times every cue with POST /time first (the real server). Then, until the first
  // answer of POST /speak, the narrator starts.
  await expect(status).toHaveText(/^Narrating chapter 1 of \d+: starting the narrator on this computer$/, {
    timeout: 3 * 60_000,
  });
  await expect.poll(() => held.length).toBe(1);
  held.shift()?.();
  // Then the line names the cue: the title card has one cue, chapter 2 has more.
  await expect(status).toHaveText(/^Narrating chapter 2 of \d+: cue 1 of \d+$/);
  await expect.poll(() => held.length).toBe(1);
  held.shift()?.();
  await expect(status).toHaveText(/^Narrating chapter 2 of \d+: cue 2 of \d+$/);
  await expect.poll(() => held.length).toBe(1);
  expect(asked.length).toBe(3);
  // The third answer never comes: the page closes first.
  await other.unrouteAll({ behavior: "ignoreErrors" });
  await other.close();
});

test("the narration API speaks a text with word times", async ({ request }) => {
  const answer = await request.post("/speak", { data: { text: "A bank in two columns.", speed: 1 } });
  expect(answer.status()).toBe(200);
  const body: { sample_rate: number; samples: string; words: { text: string; start: number }[] } = await answer.json();
  expect(body.sample_rate).toBe(24_000);
  expect(Buffer.from(body.samples, "base64").length).toBeGreaterThan(24_000);
  expect(body.words.map((w) => w.text)).toEqual(["A", "bank", "in", "two", "columns."]);
});

test("the folder's files: only inside it, no hidden files", async ({ request }) => {
  expect((await request.get("/files/package.json")).status()).toBe(200);
  expect((await request.get("/files/.git/config")).status()).toBe(404);
  expect((await request.get("/files/..%2Fsecret")).status()).toBe(404);
  const listing: string[] = await (await request.get("/folders")).json();
  expect(listing).toContain("two-columns");
});

test("one click plays; a seek into an unbuilt chapter builds and plays it", async () => {
  // Another job holds the heavy lock, so the narration waits and the seek below comes first.
  const gate = holdHeavy();
  await gate.locked;
  try {
    await page.locator("nav ol button", { hasText: title }).first().click();
    // The chapters show at once, with estimated times; seek into the last one.
    await expect(chapters()).not.toHaveCount(0);
    const target = (await chapters().count()) - 1;
    expect(target).toBeGreaterThan(0);
    await chapters().nth(target).click();
  } finally {
    await gate.release();
  }
  await playing();
  expect(await shownIndex()).toBe((await chapters().count()) - 1);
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
  await expect(page.locator(".statusbar")).toBeHidden();
  await expect(page.locator(".chapters button.pending")).toHaveCount(0);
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
  const pictures = await page.locator(".stage > div").count();
  spoken.length = 0;
  const source = await edit(CHAPTER, 'heading: "A bank in two columns"', 'heading: "A bank in two columns, edited"');
  try {
    await expect(chapters().nth(1)).toContainText("edited", { timeout: 60_000 });
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
    // The page keeps no speech: every chapter is narrated again, the title card too.
    expect(spoken.some((text) => text.includes("A bank in two columns, edited"))).toBe(true);
    expect(spoken.some((text) => text.startsWith(title))).toBe(true);
    // One picture per chapter: the old picture of chapter 1 is gone.
    await expect(page.locator(".stage > div")).toHaveCount(pictures);
    await expect(page.locator("body")).toHaveAttribute("data-mark", "same page");
    await expect(page.getByRole("alert")).toBeHidden();
  } finally {
    await writeFile(CHAPTER, source);
  }
  await expect(chapters().nth(1)).not.toContainText("edited", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
});

test("an edit of the kit: the chapter is narrated again and gets the new picture", async () => {
  await page.evaluate("document.querySelector('.stage > div[data-index=\"1\"]').dataset.old = 'yes'");
  const pictures = await page.locator(".stage > div").count();
  spoken.length = 0;
  const source = await edit(PALETTE, 'ASSET = "#52B69C"', 'ASSET = "#2E8B57"');
  try {
    await expect(page.locator(".stage > div[data-old]")).toHaveCount(0, { timeout: 60_000 });
    await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
    await expect(page.locator(".stage > div")).toHaveCount(pictures);
    expect(spoken).not.toEqual([]);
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
  // A page of its own, where the narrator of the build worker fails on its first speech: it
  // decodes the samples of the server's answer with `atob`.
  const other = await browser.newPage();
  const started = other.waitForEvent("worker", (worker) => worker.url().endsWith("/assets/build-worker.js"));
  await other.goto("/");
  // With no `atob`, the build worker's code throws.
  await (
    await started
  ).evaluate(() => {
    Object.defineProperty(self, "atob", { value: undefined });
  });
  await other.locator("nav ol button", { hasText: title }).first().click();
  const screen = await crashScreen(other, "atob is not a function");
  await expect(screen.locator(".place")).toHaveText(/^at \S+:\d+:\d+$/);
  await expect(screen.locator(".stack")).toContainText(/assets\/\S+\.js:\d+:\d+/);
  await other.close();
});

test("a section: its heading above its videos, and Next chooses the next video", async () => {
  // examples/playlist/ has no index.ts: its subfolders are the videos of the section "Playlist".
  const section = page.getByRole("list", { name: "Playlist" });
  await expect(page.getByRole("heading", { name: "Playlist" })).toBeVisible();
  await expect(section.getByRole("button")).toHaveText([numbered("Start Here"), numbered("Next Steps")]);
  await section.getByRole("button", { name: /Start Here/ }).click();
  await expect(page.locator("main")).not.toHaveAttribute("data-playback", "ended");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  const next = page.getByRole("button", { name: /^Next: \d+\. Next Steps$/ });
  await expect(next).toBeVisible();
  await next.click();
  await expect(page.locator("nav ol button.on")).toHaveText(numbered("Next Steps"));
  await expect(next).toBeHidden();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});
