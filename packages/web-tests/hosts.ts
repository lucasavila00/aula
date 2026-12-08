// The hosts of the files that the page loads from outside the site (#956): aula-voice's weight
// file (`AULA_VOICE_HOST`) and the stems (`MUSIC_HOST`). In the tests, each request to a host gets
// its file from the asset cache (`pnpm test` and CI fill it with fetch-assets.ts), with the
// header of the hosts (`Access-Control-Allow-Origin: *`). So the tests do not download from the
// hosts, and they work with no network.
import { readFile } from "node:fs/promises";

import type { Browser, BrowserContext, Page, Route } from "@playwright/test";

import { type AssetFile, assetUrl } from "../aula-narration/src/assets.ts";
import { AULA_VOICE_HOST, AULA_VOICE_WEIGHTS } from "../aula-narration/src/aula-voice.ts";
import { MUSIC_HOST, MUSIC_LIBRARY } from "../aula-narration/src/music.ts";
import { cachedAsset } from "../aula-narration/src/node.ts";
import { ASSETS } from "../dev-scripts/assets.ts";

/** The URL of aula-voice's weight file on its host. */
export const HOSTED_WEIGHTS = assetUrl(AULA_VOICE_HOST, AULA_VOICE_WEIGHTS);

/** Each hosted file, by its URL. */
const FILES = new Map<string, AssetFile>([
  [HOSTED_WEIGHTS, AULA_VOICE_WEIGHTS],
  ...MUSIC_LIBRARY.instruments.flatMap((i) => i.takes).map((file) => [assetUrl(MUSIC_HOST, file), file] as const),
]);

/** Whether `url` is on a host of the hosted files. */
export const isHosted = (url: string): boolean => url.startsWith(AULA_VOICE_HOST) || url.startsWith(MUSIC_HOST);

/** Answers a request to a host: the file from the asset cache, or 404 for another path. */
async function fromCache(route: Route): Promise<void> {
  const file = FILES.get(route.request().url());
  const headers = { "Access-Control-Allow-Origin": "*" };
  if (!file) {
    await route.fulfill({ status: 404, headers });
    return;
  }
  await route.fulfill({
    status: 200,
    headers: { ...headers, "Content-Type": "application/octet-stream" },
    body: await readFile(cachedAsset(ASSETS, file)),
  });
}

/** Serves the hosts to `target` from the asset cache. */
export async function serveHosts(target: Page | BrowserContext): Promise<void> {
  await target.route((url) => isHosted(url.href), fromCache);
}

/** A new page in a context of its own (`browser.newPage`), with the hosts served. */
export async function newHostedPage(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await serveHosts(page.context());
  return page;
}
