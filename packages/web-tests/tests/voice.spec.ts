import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { textVoice } from "@beff/aula-voice/test";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { HOSTED_ORIGIN } from "aula-engine/site";
import { hostedFile, voiceFiles } from "aula-engine/test";

import { siteServer } from "../site-server.ts";
import { recordSound } from "../sound-recorder.ts";
import { test, waitForPage } from "../test.ts";

// `loadVoice` of @beff/aula-voice in a page with no bundler: the real files of the package and the real models. The host of aula is
// the asset cache.

/** The page loads the English voice with the option `unclear` of its address, and a click speaks `text`. `said` is how each `speak`
 * ended. The package comes from another origin, as from a CDN: `localhost` is not `127.0.0.1`. */
const PAGE = `<!DOCTYPE html>
<button disabled>Speak</button>
<script type="module">
  const { loadVoice } = await import("http://localhost:" + location.port + "/index.js");

  const button = document.querySelector("button");
  window.said = [];
  window.voice = await loadVoice({ language: "en", lexicon: { nginx: { ipa: "ˈɛndʒɪn ˈɛks" } },
    unclear: new URLSearchParams(location.search).get("unclear") });
  button.disabled = false;
  button.onclick = () =>
    window.voice.speak(window.text).then(
      () => window.said.push("ended"),
      (error) => window.said.push(error.message),
    );
</script>`;

declare global {
  interface Window {
    voice: { audio(text: string): Promise<AudioBuffer>; stop(): void; close(): void };
    text: string | readonly string[];
    said: string[];
  }
}

/** The files of the English voice on the host. */
const URLS = Object.values(voiceFiles("en")).map(({ key }) => `${HOSTED_ORIGIN}/aula-cdn/${key}`);

/** Speaks `text` with a click. */
async function speak(page: Page, text: string | readonly string[]): Promise<void> {
  await page.evaluate((next) => {
    window.text = next;
  }, text);
  await page.getByRole("button").click();
}

/** Waits until `count` calls of `speak` ended, and gives how the last one did. */
async function ended(page: Page, count: number): Promise<string | null | undefined> {
  await waitForPage(page, (all) => window.said.length === all, count, { timeout: 10_000 });
  return page.evaluate(() => window.said.at(-1));
}

/** The SHA-256 of the samples of `text`. */
const soundOf = (page: Page, text: string): Promise<string> =>
  page.evaluate(async (one) => {
    const samples = (await window.voice.audio(one)).getChannelData(0);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", samples));
    return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }, text);

/** What of the speech `voiced` is not in the recording `played`, in samples: what the recording does not have at all, what is not
 * the speech from its start and up to its end (a cut), and what is wrong between the two. */
function differencesOf(voiced: Float32Array, played: readonly number[]) {
  const isSame = (at: number, i: number): boolean => Math.abs((voiced[i] ?? NaN) - (played[at + i] ?? NaN)) < 0.0001;
  // The place of the recording where the middle of the speech is.
  const middle = Array.from({ length: 1_000 }, (_, i) => (voiced.length >> 1) + i);
  const from = Array.from({ length: played.length + voiced.length }, (_, i) => i - voiced.length).find((at) =>
    middle.every((i) => isSame(at, i)),
  );
  if (from == null) return { missing: voiced.length, atStart: 0, atEnd: 0, wrong: 0 };
  const good = Array.from(voiced, (_, i) => isSame(from, i));
  const [first, last] = [good.indexOf(true), good.lastIndexOf(true)];
  return {
    missing: Math.max(0, -from) + Math.max(0, from + voiced.length - played.length),
    atStart: first,
    atEnd: voiced.length - 1 - last,
    wrong: good.slice(first, last).filter((one) => !one).length,
  };
}

/** The headers that make a page cross-origin isolated: `loadVoice` then takes the voice with threads. */
const ISOLATION = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

/** The address of a page that loads the voice, on a server with `headers`, and the files that it asked for from the host. */
async function voicePage(context: BrowserContext, headers: Readonly<Record<string, string>>) {
  const folder = dirname(fileURLToPath(import.meta.resolve("@beff/aula-voice")));
  const site = await siteServer(folder, (path, response) => {
    response.setHeader("Access-Control-Allow-Origin", "*");
    if (path === "/") {
      for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(PAGE);
      return true;
    }
    if (path === "/empty") {
      response.setHeader("Content-Type", "text/html");
      response.end("<!DOCTYPE html>");
      return true;
    }
    return false;
  });
  const asked: string[] = [];
  await context.route(`${HOSTED_ORIGIN}/**`, async (route) => {
    const url = route.request().url();
    asked.push(url);
    await route.fulfill({
      body: Buffer.from(await hostedFile({ key: url.slice(`${HOSTED_ORIGIN}/aula-cdn/`.length) })),
      headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/octet-stream" },
    });
  });
  return { url: site.url, asked, [Symbol.asyncDispose]: () => site[Symbol.asyncDispose]() };
}

/** Waits until the page has the voice, and gives the number of its threads. */
async function threadsOf(page: Page): Promise<number> {
  await expect(page.getByRole("button")).toBeEnabled({ timeout: 10_000 });
  const threads = await page.evaluate(() => (crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1));
  expect(page.workers()).toHaveLength(threads);
  return threads;
}

/** The speech of `text` in Node, with no threads. */
async function inNode(text: string): Promise<Float32Array> {
  const [voiced = new Float32Array()] = (await textVoice({ language: "en" }))([text], {});
  return voiced;
}

const sha256 = (samples: Float32Array): string => createHash("sha256").update(samples).digest("hex");

// A page loads the voice from an empty and from a full cache, speaks, stops, and gets the error of a text.
test("a page speaks a text", async ({ page, context }) => {
  await using site = await voicePage(context, {});
  const { asked } = site;
  await page.addInitScript(recordSound);

  // It stays open: WebKit drops the kept files of a private session when its last page closes. It keeps older files of the
  // voice, and a file that is no version of them.
  const other = `${HOSTED_ORIGIN}/aula-cdn/another-00000000.wav`;
  const second = await context.newPage();
  await second.goto(`${site.url}empty`);
  await second.evaluate(
    async (all) => {
      const cache = await caches.open("aula-assets");
      for (const url of all) await cache.put(url, new Response("an older file"));
    },
    [...URLS.map((url) => url.replace(/-[0-9a-f]+(\.\w+)$/, "-00000000$1")), other],
  );

  await page.goto(site.url);
  expect(await threadsOf(page)).toBe(1);
  expect(asked.toSorted()).toEqual(URLS.toSorted());
  const kept = await page.evaluate(async () => (await (await caches.open("aula-assets")).keys()).map(({ url }) => url));
  expect(kept.toSorted()).toEqual([...URLS, other].toSorted());

  // The recorder runs before the speech: it can start later than the sound of the same click.
  await page.mouse.click(300, 300);
  await waitForPage(page, () => window.played.length > 0, null, { timeout: 10_000 });
  await speak(page, "Hello to all.");
  expect(await ended(page, 1)).toBe("ended");
  // The element played each sample of the voice one time and in order: the samples of the voice in Node, in 16 bits. The last
  // ones come to the recorder after the end of the element.
  const voiced = await inNode("Hello to all.");
  const differences = async () =>
    differencesOf(voiced, await page.evaluate(() => window.played.flatMap(({ samples }) => [...samples])));
  await expect.poll(differences, { timeout: 10_000 }).toEqual({ missing: 0, atStart: 0, atEnd: 0, wrong: 0 });

  // A stop, a long time before the end. In WebKit the recorder gets no sound after the first end, so this reads the element.
  const time = (): Promise<number> => page.evaluate(() => window.elementTime());
  const first = await time();
  await speak(
    page,
    Array.from({ length: 20 }, () => "A bank keeps a part of each deposit."),
  );
  // Each text has its own part of the time of the element, far after the one before.
  await expect.poll(time).toBeGreaterThan(first + 10);
  const start = await time();
  await expect.poll(time).toBeGreaterThan(start + 0.5);
  await page.evaluate(() => window.voice.stop());
  expect(await ended(page, 2)).toBe("ended");
  const stopped = await time();
  await page.waitForTimeout(500);
  expect(await time()).toBe(stopped);

  expect(await soundOf(page, "Hello to all.")).toBe(sha256(voiced));

  await speak(page, "Write to __init__ now.");
  expect(await ended(page, 3)).toBe(
    '"__init__" is not clear: it is not a form that aula reads aloud\n' +
      "fix: write the words that a person says; or give its sounds in `ipa`, with the number of the word",
  );
  await speak(page, " ");
  expect(await ended(page, 4)).toBe("the text has no words");
  await page.evaluate(() => {
    window.voice.close();
    window.voice.close();
  });
  await expect.poll(() => page.workers().length).toBe(0);

  // The second visit downloads nothing. Its voice says nothing in the place of a part that is not clear.
  await page.goto(`${site.url}?unclear=silence`);
  await expect(page.getByRole("button")).toBeEnabled({ timeout: 10_000 });
  expect(asked).toHaveLength(URLS.length);
  expect(await soundOf(page, "We meet on 3/4 at the bank.")).toBe(await soundOf(page, "We meet on, at the bank."));
  const nothing = await page.evaluate(async () => [...(await window.voice.audio("3/4.")).getChannelData(0)]);
  expect(nothing).toEqual(Array.from({ length: 0.65 * 48_000 }, () => 0));
  await speak(page, "3/4.");
  expect(await ended(page, 1)).toBe("ended");
});

test("a page with cross-origin isolation speaks a text with threads, with the same samples", async ({
  page,
  context,
}) => {
  await using site = await voicePage(context, ISOLATION);
  await page.goto(site.url);
  expect(await threadsOf(page)).toBeGreaterThan(1);
  expect(await soundOf(page, "Hello to all.")).toBe(sha256(await inNode("Hello to all.")));
  await speak(page, "Hello to all.");
  expect(await ended(page, 1)).toBe("ended");
});
