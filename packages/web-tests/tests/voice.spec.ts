import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, type Page } from "@playwright/test";
import { HOSTED_ORIGIN } from "aula-engine/site";
import { hostedFile, voiceFiles } from "aula-engine/test";

import { siteServer } from "../site-server.ts";
import { recordSound } from "../sound-recorder.ts";
import { test, waitForPage } from "../test.ts";

// `loadVoice` of @beff/aula-voice in a page with no bundler: the real files of the package and the real models. The host of aula is
// the asset cache.

/** The page loads the English voice, and a click speaks `text`. `said` is how each `speak` ended. */
const PAGE = `<!DOCTYPE html>
<button disabled>Speak</button>
<script type="module">
  import { loadVoice } from "/index.js";

  const button = document.querySelector("button");
  window.said = [];
  window.voice = await loadVoice({ language: "en", lexicon: { nginx: { ipa: "ˈɛndʒɪn ˈɛks" } } });
  button.disabled = false;
  button.onclick = () =>
    window.voice.speak(window.text).then(
      () => window.said.push("ended"),
      (error) => window.said.push(error.message),
    );
</script>`;

declare global {
  interface Window {
    voice: { stop(): void; close(): void };
    text: string;
    said: string[];
  }
}

/** The files of the English voice on the host. */
const URLS = Object.values(voiceFiles("en")).map(({ key }) => `${HOSTED_ORIGIN}/aula-cdn/${key}`);

/** The seconds of sound that the page played, without the samples at 0. */
const heard = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      window.played.flatMap(({ samples }) => [...samples]).filter((sample) => sample !== 0).length / window.playedRate,
  );

/** Speaks `text` with a click. */
async function speak(page: Page, text: string): Promise<void> {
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

test("a page loads the voice from an empty and from a full cache, speaks, stops, and gets the error of a text", async ({
  page,
  context,
}) => {
  const folder = dirname(fileURLToPath(import.meta.resolve("@beff/aula-voice")));
  let brokenWorklet = true;
  await using site = await siteServer(folder, (path, response) => {
    if (path === "/") {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(PAGE);
      return true;
    }
    if (path === "/empty") {
      response.setHeader("Content-Type", "text/html");
      response.end("<!DOCTYPE html>");
      return true;
    }
    if (!brokenWorklet || !path.startsWith("/voice-worklet-")) return false;
    brokenWorklet = false;
    response.writeHead(503);
    response.end();
    return true;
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
  await page.addInitScript(recordSound);
  const button = page.getByRole("button");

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
  await expect(button).toBeEnabled({ timeout: 10_000 });
  expect(asked.toSorted()).toEqual(URLS.toSorted());
  const kept = await page.evaluate(async () => (await (await caches.open("aula-assets")).keys()).map(({ url }) => url));
  expect(kept.toSorted()).toEqual([...URLS, other].toSorted());

  // The script of the output does not load the first time. The next click loads it.
  await speak(page, "Hello to all.");
  expect(await ended(page, 1)).toMatch(/voice-worklet-\w+\.js did not load$/);
  await speak(page, "Hello to all.");
  expect(await ended(page, 2)).toBe("ended");
  const first = await heard(page);
  expect(first).toBeGreaterThan(0.5);

  // A stop, a long time before the end.
  await speak(page, "A bank keeps a part of each deposit. ".repeat(20));
  await expect.poll(() => heard(page)).toBeGreaterThan(first + 0.5);
  await page.evaluate(() => window.voice.stop());
  expect(await ended(page, 3)).toBe("ended");
  // The fall of the sound, and the samples that were on their way to the recorder.
  await page.waitForTimeout(500);
  const stopped = await heard(page);
  await page.waitForTimeout(500);
  expect(await heard(page)).toBe(stopped);

  await speak(page, "Write to __init__ now.");
  expect(await ended(page, 4)).toBe(
    'the text: "__init__" is not clear: it is not a form that aula reads aloud\n' +
      "fix: write the words that a person says; or give its sounds in `ipa`, with the number of the word",
  );
  await speak(page, " ");
  expect(await ended(page, 5)).toBe("the text has no words");
  await page.evaluate(() => {
    window.voice.close();
    window.voice.close();
  });

  // The second visit downloads nothing.
  await page.reload();
  await expect(button).toBeEnabled({ timeout: 10_000 });
  expect(asked).toHaveLength(URLS.length);
});
