// A host of players, as the tests of @beff/aula-player and aula-cloud make one: the list of the
// videos of the site of the fixtures with each bundle at a path of the host, and a player's
// `index.html` filled with `player-page` of the engine that points at the list
// (player-package.spec.ts, cloud.spec.ts).
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, type FrameLocator, type Page } from "@playwright/test";
import { getEngine, memoryStorage, type PinnedFile } from "aula-engine";
import { packagedFiles, requireTex } from "aula-engine/node";

import { videoRun } from "../aula/src/run-engine.ts";
import { FIXTURES_SITE } from "./sites.ts";

/** Where the host puts what the page loads: its base (the folder of the player), its list, the
 * folder of the bundle of each video (other videos of the list get a folder with nothing) and the
 * folder of the hosted files (`aula-assets/` of the site of the fixtures). Each is a path. */
export interface HostPaths {
  base: string;
  list: string;
  bundles: Readonly<Record<string, string>>;
  hosted: string;
}

/** The list of the host and the page (`player` is the folder of a player). */
export async function hostPage(player: string, paths: HostPaths): Promise<{ list: unknown; html: string }> {
  const name = (await readdir(FIXTURES_SITE)).find((file) => /^site-[0-9a-f]+\.json$/.test(file));
  if (name == null) throw new Error(`the site in ${FIXTURES_SITE} has no site list`);
  const list: unknown = JSON.parse(await readFile(join(FIXTURES_SITE, name), "utf8"));
  const sitePaths: unknown = Reflect.get(Object(Reflect.get(Object(list), "right")), "paths");
  const videos: { id: string; bundle: string }[] = Reflect.get(Object(sitePaths), "videos");
  for (const video of videos) video.bundle = paths.bundles[video.id] ?? "/nowhere/";
  const hostedFiles: { url: string }[] = Reflect.get(Object(sitePaths), "hosted");
  for (const file of hostedFiles) file.url = `${paths.hosted}${file.url.replace(/^aula-assets\//, "")}`;
  // The weight file and the voices of the site of the fixtures.
  const site = await readFile(join(FIXTURES_SITE, "index.html"), "utf8");
  const data: unknown = JSON.parse(
    /<script id="aula-page" type="application\/json">(.*?)<\/script>/.exec(site)?.[1] ?? "{}",
  );
  const weights: PinnedFile & { url: string } = Reflect.get(Object(data), "weights");
  const voices: string[] = Reflect.get(Object(data), "voices");
  const html = await playerPage(player, {
    title: "Finance",
    video: true,
    base: paths.base,
    head: "",
    data: {
      list: paths.list,
      weightsUrl: `${paths.hosted}${weights.url.replace(/^aula-assets\//, "")}`,
      weights: { host: weights.host, name: weights.name, bytes: weights.bytes, sha256: weights.sha256 },
      language: "en",
      voices,
    },
  });
  expect(html).not.toContain("{{aula:");
  return { list, html };
}

/** The `index.html` of the player in the folder `player`, filled by `player-page` of the engine
 * with `options`, as a host fills it. */
export async function playerPage(
  player: string,
  options: Parameters<ReturnType<typeof getEngine>["site"]["playerPage"]>[2],
): Promise<string> {
  const manifest = await readFile(join(player, "aula-player.json"), "utf8");
  const bag = {
    runStorage: memoryStorage(),
    assets: {
      ...packagedFiles((url) => readFile(url)),
      hosted: (file: PinnedFile) => Promise.resolve({ _tag: "Left" as const, left: `no hosted file (${file.name})` }),
    },
    tex: { sync: requireTex },
  };
  await using run = await videoRun(bag);
  const template = await readFile(join(player, "index.html"), "utf8");
  return getEngine(bag).site.playerPage(manifest, template, options);
}

/** Waits until the build of the page (or of the player in a frame) is done, and plays. A page of
 * the app shows the player in an iframe: `plays` goes into the iframe when the page has one. */
export async function plays(page: Page | FrameLocator): Promise<void> {
  let frame: Page | FrameLocator = page;
  if ("goto" in page && (await page.locator("iframe").count()) > 0) frame = page.frameLocator("iframe");
  const main = frame.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 120_000 });
  await frame.locator("main .play").click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(frame.getByRole("alert")).toBeHidden();
}
