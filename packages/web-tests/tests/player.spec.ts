import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { EXAMPLES } from "../examples.ts";

// One build of the first example project (packages/example-videos/examples), from scratch,
// followed in one page. The server lists only the examples.
test.describe.configure({ mode: "serial" });

const [first] = EXAMPLES;
if (!first) throw new Error("no example project");
const { slug, title } = first;
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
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
// The server's `/progress/<slug>` answer, while a build runs or after it (src/web/types.ts).
interface Progress {
  building: boolean;
  waiting?: string;
  published: number;
  chapters: { title: string; start: number; ready: boolean }[];
  error?: string;
  changed?: { type: "changed"; revisions: number[] };
}
const progress = async (request: APIRequestContext): Promise<Progress> => {
  const body: Progress = await (await request.get(`/progress/${slug}`)).json();
  return body;
};
// Asks for the host's heavy lock with the native tool. `locked` resolves once it is held;
// `release` frees it and resolves when the lock child has exited (the lock is free).
const holdHeavy = (): { locked: Promise<void>; release: () => Promise<void> } => {
  const tool = fileURLToPath(new URL("../../../target/release/lonim-render", import.meta.url));
  const child = spawn(tool, ["lock", "heavy"], { stdio: ["pipe", "pipe", "inherit"] });
  const exited = once(child, "exit");
  const locked = once(child.stdout, "data").then(([line]) => {
    expect(String(line).trim()).toBe("locked");
  });
  return {
    locked,
    release: async () => {
      child.stdin.end();
      await exited;
    },
  };
};
// Chapter `index` of a progress answer.
const chapter = (answer: Pick<Progress, "chapters">, index: number): Progress["chapters"][number] => {
  const found = answer.chapters[index];
  if (!found) throw new Error(`no chapter ${String(index)} in ${JSON.stringify(answer.chapters)}`);
  return found;
};

test("lists the example projects", async () => {
  await expect(page.locator("nav button")).toHaveText(EXAMPLES.map((example) => example.title));
});

// The build's progress at the moment playback started.
let atStart: Progress | undefined;

test("autoplay and seeking ahead: one click plays, a seek into an unbuilt chapter builds it first", async ({
  request,
}) => {
  // Another job holds the heavy lock, so the build waits before it narrates anything and the
  // seek below reaches it first, however fast the narrator loads.
  const gate = holdHeavy();
  await gate.locked;
  await page.getByRole("button", { name: title, exact: true }).click();
  // The chapters show at once, with estimated times; seek into the last one.
  const chapters = page.getByRole("list", { name: "Chapters" }).getByRole("button");
  await expect(chapters).not.toHaveCount(0);
  await expect.poll(async () => (await progress(request)).waiting, { timeout: 60_000 }).toBe("heavy");
  const { chapters: estimated } = await progress(request);
  const target = estimated.length - 1;
  expect(target).toBeGreaterThan(0);
  const sought = page.waitForResponse((response) => response.url().includes(`/watch/${slug}/seek`));
  await page.getByRole("slider", { name: "Seek" }).fill(String(chapter({ chapters: estimated }, target).start + 0.5));
  await sought;
  await gate.release();
  // The build holds the heavy lock for one chapter at a time. Ask for it again once the build
  // has it: the build then waits after the sought chapter, however fast it narrates, and
  // playback must start while it waits.
  await expect.poll(async () => (await progress(request)).waiting, { timeout: 60_000 }).toBeUndefined();
  const second = holdHeavy();
  try {
    // The sought chapter is built before the ones before it.
    let built: Pick<Progress, "chapters"> = { chapters: estimated };
    await expect
      .poll(async () => chapter((built = await progress(request)), target).ready, {
        intervals: [100],
        timeout: 3 * 60_000,
      })
      .toBe(true);
    expect(chapter(built, 0).ready).toBe(false);
    await second.locked;
    await expect.poll(async () => (await progress(request)).waiting, { timeout: 60_000 }).toBe("heavy");
    await playing();
    atStart = await progress(request);
  } finally {
    await second.release();
  }
  expect(await shownIndex()).toBe(target);
  await expect(page.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "false");
  // Playing means the clock moves.
  const before = await position();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(before + 1);
  await expect(page.getByRole("alert")).toBeHidden();
});

test("streaming: playback starts before the build ends", async () => {
  expect(atStart?.building).toBe(true);
});

test("seeking back to 0 waits for the title, then plays it", async () => {
  await page.getByRole("slider", { name: "Seek" }).fill("0");
  // The player may still be playing the chapter it was in: wait for the title to show.
  await expect.poll(shownIndex, { timeout: 3 * 60_000 }).toBe(0);
  await playing();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(0.5);
});

test("seeking across a chapter boundary plays on into the next chapter", async ({ request }) => {
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  const boundary = chapter(await progress(request), 1).start;
  await page.getByRole("slider", { name: "Seek" }).fill(String(boundary - 1));
  await playing();
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(boundary + 0.5);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing");
  expect(await shownIndex()).toBe(1);
});

test("chapters: one per chapter, clicking one seeks there", async ({ request }) => {
  const answer = await progress(request);
  const buttons = page.getByRole("list", { name: "Chapters" }).getByRole("button");
  await expect(buttons).toHaveCount(answer.chapters.length);
  await expect(buttons.nth(1)).toContainText(chapter(answer, 1).title);
  await buttons.nth(1).click();
  expect(await position()).toBeGreaterThanOrEqual(chapter(answer, 1).start - 0.1);
});

test("a clean finish: the video plays to the end, with no build internals shown", async ({ request }) => {
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  // Only the player and the chapters: no chapter counters or build log.
  await expect(page.locator("main")).not.toContainText(/Built|Narrating|\d+ chapters?\b|\d+ of \d+/i);
  await expect(page.locator(".statusbar")).toBeHidden();
  const done = await progress(request);
  expect(done.error).toBeUndefined();
  expect(done.published).toBe(done.chapters.length);
  for (let index = 0; index < done.chapters.length; index++) {
    const name = String(index).padStart(4, "0");
    const audio = await request.head(`/files/${slug}/watch/${name}.wav`);
    expect(audio.headers()["content-type"]).toBe("audio/wav");
    const range = await request.get(`/files/${slug}/watch/${name}.wav`, {
      headers: { Range: "bytes=0-3" },
    });
    expect(range.status()).toBe(206);
    expect((await range.body()).toString()).toBe("RIFF");
    const lottie: { layers: unknown[] } = await (await request.get(`/files/${slug}/watch/${name}.json`)).json();
    expect(lottie.layers.length).toBeGreaterThan(0);
  }
});

// The scene of the first example's chapter 1, and the kit's palette (a linked workspace package).
const SCENE = new URL("../../example-videos/examples/two-columns/a-bank-in-two-columns.ts", import.meta.url);
const PALETTE = new URL("../../example-kit/palette.ts", import.meta.url);

/** Replaces `from` with `to` in `file`; returns the old text. */
const edit = async (file: URL, from: string, to: string): Promise<string> => {
  const source = await readFile(file, "utf8");
  expect(source).toContain(from);
  await writeFile(file, source.replace(from, to));
  return source;
};

/** Waits until the build of the page is done and its chapter revisions are `revisions`. */
const settled = async (request: APIRequestContext, revisions: number[]): Promise<void> => {
  await expect
    .poll(async () => (await progress(request)).changed?.revisions, { timeout: 3 * 60_000 })
    .toEqual(revisions);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
};

test("an edit: the server builds the changed chapter again, and the page shows it without a reload", async ({
  request,
}) => {
  const before = await progress(request);
  const at = chapter(before, 1).start + 0.5;
  await page.getByRole("slider", { name: "Seek" }).fill(String(at));
  await expect.poll(position).toBeCloseTo(at, 1);
  // A reload of the page would lose this mark.
  await page.evaluate("document.body.dataset.mark = 'same page'");
  const chapters = page.getByRole("list", { name: "Chapters" }).getByRole("button");
  const heading = 'heading: "A bank in two columns"';
  const source = await edit(SCENE, heading, 'heading: "A bank in two columns, edited"');
  try {
    await expect(chapters.nth(1)).toContainText("edited", { timeout: 60_000 });
    // Chapter 1 is narrated again; the title card is the same, so it stays.
    expect(chapter(await progress(request), 0).ready).toBe(true);
    await settled(request, [0, 1]);
    await expect.poll(shownIndex, { timeout: 30_000 }).toBe(1);
    // One picture per chapter: the old picture of chapter 1 is gone.
    await expect(page.locator(".stage > div")).toHaveCount(before.chapters.length);
    await expect.poll(position).toBeCloseTo(at, 1);
    await expect(page.locator("body")).toHaveAttribute("data-mark", "same page");
    await expect(page.getByRole("alert")).toBeHidden();
  } finally {
    await writeFile(SCENE, source);
  }
  await expect(chapters.nth(1)).not.toContainText("edited", { timeout: 60_000 });
  await settled(request, [0, 2]);
});

test("an edit of the kit: the chapter keeps its narration and gets the new picture", async ({ request }) => {
  const before = await progress(request);
  await page.evaluate("document.querySelector('.stage > div[data-index=\"1\"]').dataset.old = 'yes'");
  const source = await edit(PALETTE, 'ASSET = "#52B69C"', 'ASSET = "#2E8B57"');
  try {
    await settled(request, [0, 3]);
    // The old picture of chapter 1 is replaced; the narration and the timeline stay.
    await expect(page.locator(".stage > div[data-old]")).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator(".stage > div")).toHaveCount(before.chapters.length);
    expect((await progress(request)).chapters).toEqual(before.chapters);
    await expect(page.locator("body")).toHaveAttribute("data-mark", "same page");
  } finally {
    await writeFile(PALETTE, source);
  }
  await settled(request, [0, 4]);
});
