import { type BrowserContext, expect, type Page } from "@playwright/test";
import { CATALOG, ENGLISH_WEIGHTS, SITE_WEIGHTS } from "../hosts.ts";
import { press } from "../controls.ts";
import { fakeVoice, idleVoice, quietVoice } from "../fake-voice.ts";
import { profileContext } from "../profile.ts";
import { test } from "../test.ts";

const STEMS = CATALOG.tracks.find((track) => track.id === "major-125")?.instruments.length ?? 0;

// The page downloads aula-voice's weight file and the stems of the first video's music from the
// site's copy (`aula build --copy-cdn`), one time, and checks their SHA-256. It keeps them in
// Cache Storage by their URL (#961, #1101). A later visit takes the kept copies, with no request.
// The test runs in a browser profile on disk (profile.ts), as a viewer's browser does, and opens
// it again for the later visit.
test("the page keeps aula-voice's weight file and the stems in Cache Storage, and a later visit does not download them", async ({
  playwright,
  browserName,
  baseURL,
  viewport,
}) => {
  if (baseURL == null) throw new Error("the project has no baseURL");
  const weights = new URL(SITE_WEIGHTS, baseURL).href;
  await using profile = await profileContext(playwright, browserName, { baseURL, viewport });
  const asked: string[] = [];
  const stems: string[] = [];
  const visit = async (context: BrowserContext, speaks: boolean): Promise<Page> => {
    // A route sees the requests of the page's workers too: the stems load in the paint worker.
    await context.route(
      (url) => url.pathname.endsWith(".wav"),
      async (route) => {
        stems.push(route.request().url());
        await route.fallback();
      },
    );
    const opened = await context.newPage();
    if (speaks) await fakeVoice(opened, quietVoice, 50);
    else await fakeVoice(opened, idleVoice, 0);
    opened.on("request", (request) => {
      if (request.url() === weights) asked.push(request.url());
    });
    await opened.goto("/a-long-music-video/");
    return opened;
  };
  const page = await visit(profile.context, false);
  const kept = (): Promise<number> =>
    page.evaluate(async (url) => {
      const copy = await (await caches.open("aula-assets")).match(url);
      return copy ? (await copy.arrayBuffer()).byteLength : 0;
    }, weights);
  await expect.poll(kept, { timeout: 120_000 }).toBe(ENGLISH_WEIGHTS.bytes);
  expect(asked).toEqual([weights]);
  /** The URLs of the stems in Cache Storage. */
  const keptStems = (): Promise<string[]> =>
    page.evaluate(async () =>
      (await (await caches.open("aula-assets")).keys()).map((key) => key.url).filter((url) => url.endsWith(".wav")),
    );
  await expect.poll(async () => (await keptStems()).length, { timeout: 120_000 }).toBe(STEMS);
  expect(stems.toSorted()).toEqual((await keptStems()).toSorted());
  // The later visit speaks, so that it can play: a video plays only when all the stems of its bed
  // are loaded (ADR 06).
  const later = await visit(await profile.reopen(), true);
  await press(later.locator("main button.play"));
  await expect(later.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 120_000 });
  expect(asked).toEqual([weights]);
  expect(stems).toHaveLength(STEMS);
  await expect(later.getByRole("alert")).toHaveCount(0);
});
