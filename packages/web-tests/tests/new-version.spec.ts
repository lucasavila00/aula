import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page } from "@playwright/test";

import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { manifestUrl, playerChunk } from "../site-names.ts";
import { fileHeaders, sendFile, siteServer } from "../site-server.ts";
import { PAGES_SITE } from "../sites.ts";
import { openPlaylist, playlistItems, test, views } from "../test.ts";

// A site gets a new version while a page of it is open (ADR 43): the files of the old version are
// not on the server any more. The page loads again when it must, and only then. The code is the same in each
// browser: only the two tests that found a fault of WebKit run in all of them (#2517, #2554).

const VIDEO = "a-late-video";
const OTHER = "a-second-music-video";
const NEW_VERSION = "f".repeat(64);

/** What changed in the new version: the player, or only the video `VIDEO`. */
type Change = "player" | "video";

/** The names that change in the new version, from the root of the site, with the new name of each. */
async function newNames(change: Change): Promise<[string, string][]> {
  const html = readFileSync(join(PAGES_SITE, "index.html"), "utf8");
  if (change === "player") {
    // Each script of the player, with the digits of its hash in the other order.
    return readdirSync(join(PAGES_SITE, "aula-npm/assets")).flatMap((file): [string, string][] => {
      const hash = /-([\da-f]{8})\.js(?:on)?$/.exec(file)?.[1];
      return hash == null ? [] : [[file, file.replace(hash, hash.split("").toReversed().join(""))]];
    });
  }
  const list = /"list":"([^"]+)"/.exec(html)?.[1] ?? "";
  const manifest = await manifestUrl(`http://site/${VIDEO}/`, (url) =>
    Promise.resolve(
      readFileSync(join(PAGES_SITE, new URL(url).pathname, url.endsWith("/") ? "index.html" : ""), "utf8"),
    ),
  );
  const times = new RegExp(`"${VIDEO}":\\{[^]*?"times":\\{"[^"]+":"([\\da-f]{64})"`).exec(html)?.[1] ?? "";
  return [
    [times, "f".repeat(64)],
    [list, "site-ffffffff.json"],
    [manifest.split("/").at(-1) ?? "", "aula-bundle-ffffffff.json"],
  ];
}

/** A server of the site of `PAGES_SITE`. `deploy` puts the new version on it: each page, script and
 * site list names the new files, and the old names answer 404. A path that `missing` takes answers 404
 * in the old version. `at` runs before the answer of each path. */
async function versions(
  change: Change,
  missing: (path: string) => boolean,
  at?: ((path: string, deploy: () => void) => void) | null | undefined,
) {
  const names = await newNames(change);
  let deployed = false;
  const deploy = (): void => {
    deployed = true;
  };
  const site = await siteServer(PAGES_SITE, (path, response) => {
    at?.(path, deploy);
    if (!deployed) {
      if (!missing(path)) return false;
      response.writeHead(404);
      response.end();
      return true;
    }
    if (names.some(([old]) => path.includes(old)) || missing(path)) {
      response.writeHead(404);
      response.end();
      return true;
    }
    const old = names.reduce((name, [from, to]) => name.replace(to, from), path);
    const file = join(PAGES_SITE, old.endsWith("/") ? `${old}index.html` : old);
    if (!/(?:\/|\.js|\.json)$/.test(old)) {
      sendFile(response, file);
      return true;
    }
    const text = names
      .reduce((all, [from, to]) => all.replaceAll(from, to), readFileSync(file, "utf8"))
      .replace(/"version":"[\da-f]+"/, `"version":"${NEW_VERSION}"`);
    response.writeHead(200, fileHeaders(old.endsWith("/") ? "index.html" : old));
    response.end(text);
    return true;
  });
  return { ...site, deploy };
}

/** Counts the full loads of `page`. */
function countLoads(page: Page): () => number {
  let loads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest()) loads += 1;
  });
  return () => loads;
}

/** The version of the site that `page` shows. */
const versionOf = (page: Page): Promise<string> =>
  page
    .locator("#aula-page")
    .textContent()
    .then((text) => String(JSON.parse(text ?? "{}").host?.version));

const main = (page: Page) => page.locator("main");
const seconds = (page: Page) => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
/** Waits until the page shows the video with its sound. */
const built = (page: Page) => expect(main(page)).toHaveAttribute("data-working", "false", { timeout: 60_000 });

const noFile = (): boolean => false;

test.beforeEach(async ({ page }) => {
  await fakeVoice(page, quietVoice, 0);
});

for (const change of ["player", "video"] as const) {
  // The page does the same for the two: only the names of the files are different.
  const tag = change === "video" ? ["@chromium"] : [];
  test(`a new version of the ${change}: the page of another video loads in full`, { tag }, async ({ page }) => {
    await using site = await versions(change, noFile);
    const loads = countLoads(page);
    await page.goto(`${site.url}${VIDEO}/`);
    await built(page);
    // With the same version, a move is no load.
    await views(page).getByRole("tab", { name: "Slides" }).click();
    await expect(page).toHaveURL(`${site.url}${VIDEO}/slides/`);
    await views(page).getByRole("tab", { name: "Video" }).click();
    await expect(page.locator("main > .player")).toBeVisible();
    // The page of the playlist asks for its version before the new version comes.
    const asked = page.waitForResponse(site.url);
    await openPlaylist(page);
    await (await asked).finished();
    expect(loads()).toBe(1);
    site.deploy();
    await playlistItems(page).filter({ hasText: "A Second Music Video" }).first().click();
    await expect.poll(loads, { timeout: 30_000 }).toBe(2);
    await expect(page).toHaveURL((url) => url.pathname === `/${OTHER}/`);
    await built(page);
    expect(await versionOf(page)).toBe(NEW_VERSION);
    // The click on the video plays it, also after the load.
    await expect(main(page)).not.toHaveAttribute("data-playback", "paused");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(loads()).toBe(2);
  });
}

test("a click on a video while the page of the playlist loads again: the page of the video loads", async ({ page }) => {
  await using site = await versions("player", noFile);
  await page.goto(`${site.url}${VIDEO}/`);
  await built(page);
  // The question of the page of the playlist waits until the page shows, and its load until the click.
  const shown = Promise.withResolvers<void>();
  const clicked = Promise.withResolvers<void>();
  await page.route(site.url, async (route) => {
    await (route.request().isNavigationRequest() ? clicked.promise : shown.promise);
    await route.continue();
  });
  await openPlaylist(page);
  // The page clicks by itself when its load starts: Playwright waits for the load in Chromium.
  await playlistItems(page)
    .filter({ hasText: "A Second Music Video" })
    .first()
    .evaluate((item: HTMLElement) => {
      new MutationObserver((_changes, observer) => {
        observer.disconnect();
        item.click();
      }).observe(document.documentElement, { attributeFilter: ["data-aula-reload"] });
    });
  const video = page.waitForRequest((request) => new URL(request.url()).pathname === `/${OTHER}/`);
  site.deploy();
  shown.resolve();
  await video;
  clicked.resolve();
  await expect.poll(() => versionOf(page), { timeout: 30_000 }).toBe(NEW_VERSION);
  await expect(page).toHaveURL((url) => url.pathname === `/${OTHER}/`);
  await built(page);
  await expect(main(page)).not.toHaveAttribute("data-playback", "paused");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test(
  "a new version of the player: a file that the page needs loads the page again, and the video plays",
  { tag: "@chromium" },
  async ({ page }) => {
    // The new version comes just before the page asks for its audio worklet.
    let asked = 0;
    let worklet = false;
    await using site = await versions(
      "player",
      () => worklet,
      (path, deploy) => {
        worklet = path.includes("player-worklet") && asked++ === 0;
        if (worklet) deploy();
      },
    );
    const loads = countLoads(page);
    await page.goto(`${site.url}${VIDEO}/`);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(loads, { timeout: 30_000 }).toBe(2);
    await expect(page).toHaveURL(`${site.url}${VIDEO}/`);
    await built(page);
    expect(await versionOf(page)).toBe(NEW_VERSION);
    await expect(main(page)).not.toHaveAttribute("data-playback", "paused");
    await expect(page.getByRole("alert")).toHaveCount(0);
  },
);

test(
  "a new version of a video: a file of it that the page needs loads the page again, and the video plays",
  { tag: "@chromium" },
  async ({ page }) => {
    // The new version comes between the page and the times of its video.
    let files = 0;
    await using site = await versions("video", noFile, (path, deploy) => {
      if (path.includes("/aula-mix/") && files++ === 0) deploy();
    });
    const loads = countLoads(page);
    await page.goto(`${site.url}${VIDEO}/`);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(loads, { timeout: 30_000 }).toBe(2);
    await built(page);
    expect(await versionOf(page)).toBe(NEW_VERSION);
    await expect(main(page)).not.toHaveAttribute("data-playback", "paused");
    await expect(page.getByRole("alert")).toHaveCount(0);
  },
);

test(
  "a new version of the player: a file that a worker needs loads the page again",
  { tag: "@chromium" },
  async ({ page }) => {
    let scripts = 0;
    await using site = await versions("player", noFile, (path, deploy) => {
      if (path.endsWith(playerChunk("paint-worker")) && scripts++ === 0) deploy();
    });
    const loads = countLoads(page);
    await page.goto(`${site.url}${VIDEO}/`);
    await expect.poll(loads, { timeout: 30_000 }).toBe(2);
    await built(page);
    expect(await versionOf(page)).toBe(NEW_VERSION);
    await expect(page.getByRole("alert")).toHaveCount(0);
  },
);

test(
  "a video that is paused is paused at its start when the page loads again",
  { tag: "@chromium" },
  async ({ page }) => {
    await using site = await versions("player", noFile);
    const loads = countLoads(page);
    await page.goto(`${site.url}${VIDEO}/`);
    await built(page);
    await page.getByRole("slider", { name: "Seek" }).fill("5");
    await expect.poll(() => seconds(page)).toBe(5);
    site.deploy();
    await views(page).getByRole("tab", { name: "Slides" }).click();
    await expect.poll(loads, { timeout: 30_000 }).toBe(2);
    await expect(page).toHaveURL(`${site.url}${VIDEO}/slides/`);
    await views(page).getByRole("tab", { name: "Video" }).click();
    await built(page);
    await expect.poll(() => seconds(page)).toBe(0);
    await expect(main(page)).toHaveAttribute("data-playback", "paused");
  },
);

test(
  "a file that is missing in the same version: the error screen names it, and the page does not load again",
  { tag: "@chromium" },
  async ({ page }) => {
    await using site = await versions("player", (path) => path.endsWith(playerChunk("paint-worker")));
    const loads = countLoads(page);
    await page.goto(`${site.url}${VIDEO}/`);
    const alert = page.getByRole("alert");
    await expect(alert.locator(".message")).toHaveText(`${site.url}${playerChunk("paint-worker")} did not load`);
    await expect(alert).not.toContainText("window");
    expect(loads()).toBe(1);
  },
);

test(
  "a cache that gives the old page again: the page loads again one time, then shows the error",
  { tag: "@chromium" },
  async ({ page }) => {
    // A load of the page always gets the old page, and the question of the page the new one.
    await using site = await siteServer(PAGES_SITE, (path, response, request) => {
      if (path.endsWith(playerChunk("paint-worker"))) {
        response.writeHead(404);
        response.end();
        return true;
      }
      if (!path.endsWith("/") || request.headers["sec-fetch-dest"] === "document") return false;
      const html = readFileSync(join(PAGES_SITE, path, "index.html"), "utf8");
      response.writeHead(200, fileHeaders("index.html"));
      response.end(html.replace(/"version":"[\da-f]+"/, `"version":"${NEW_VERSION}"`));
      return true;
    });
    const loads = countLoads(page);
    await page.goto(`${site.url}${VIDEO}/`);
    await expect(page.getByRole("alert")).toContainText(`/${playerChunk("paint-worker")} did not load`, {
      timeout: 30_000,
    });
    expect(loads()).toBe(2);
  },
);
