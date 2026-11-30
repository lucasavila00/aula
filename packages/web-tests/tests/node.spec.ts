import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

import { EXAMPLES } from "../examples.ts";

// The Node build, served by `lonim web`: one build of the first example project, from
// scratch, in the page, narrated by the server's own narration API (its default narrator).
test.describe.configure({ mode: "serial" });

const [first] = EXAMPLES;
if (!first) throw new Error("no example project");
const { title } = first;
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
const chapters = () => page.getByRole("list", { name: "Chapters" }).getByRole("button");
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

test("lists the workspace's projects", async () => {
  for (const example of EXAMPLES) {
    await expect(page.locator("nav ul button", { hasText: example.title }).first()).toBeVisible();
  }
});

test("the narration API speaks a text with word times, for any origin", async ({ request }) => {
  const answer = await request.post("/speak", { data: { text: "A bank in two columns.", speed: 1 } });
  expect(answer.status()).toBe(200);
  expect(answer.headers()["access-control-allow-origin"]).toBe("*");
  const body: { sample_rate: number; samples: string; words: { text: string; start: number }[] } = await answer.json();
  expect(body.sample_rate).toBe(24_000);
  expect(Buffer.from(body.samples, "base64").length).toBeGreaterThan(24_000);
  expect(body.words.map((w) => w.text)).toEqual(["A", "bank", "in", "two", "columns."]);
  const preflight = await request.fetch("/speak", { method: "OPTIONS" });
  expect(preflight.status()).toBe(204);
});

test("the workspace's files: only inside it, no hidden files", async ({ request }) => {
  expect((await request.get("/files/package.json")).status()).toBe(200);
  expect((await request.get("/files/.git/config")).status()).toBe(404);
  expect((await request.get("/files/..%2Fsecret")).status()).toBe(404);
  const listing: { folders: string[] } = await (await request.get("/folders/packages")).json();
  expect(listing.folders).toContain("example-kit");
});

test("one click plays; a seek into an unbuilt chapter builds and plays it", async () => {
  // Another job holds the heavy lock, so the narration waits and the seek below comes first.
  const gate = holdHeavy();
  await gate.locked;
  try {
    await page.locator("nav ul button", { hasText: title }).first().click();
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
});

test("settings: the default narrator is this server", async () => {
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: "Server" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Server URL" })).toHaveValue(new URL(page.url()).origin);
  await page.getByRole("button", { name: "Cancel" }).click();
});
