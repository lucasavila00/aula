import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, type Page, test } from "@playwright/test";
import { getEngine, memoryStorage, type PinnedFile } from "aula-engine";
import { packagedFiles, requireTex } from "aula-engine/node";
import { uiStrings } from "aula-site";

import { videoRun } from "../../aula/src/run-engine.ts";
import { fileHeaders, sendFile, siteServer } from "../site-server.ts";
import { FIXTURES_SITE } from "../sites.ts";

// The npm package @beff/aula-player (the folder that it packs, packages/aula-player/dist/) as a
// host of players uses it: the host serves the player at its own path, fills its `index.html`
// with `player-page` of the engine, and writes a list of videos whose bundles are at other paths.
// The bundles and the hosted files are the ones of the site of the fixtures.

const PLAYER = fileURLToPath(new URL("../../aula-player/dist/", import.meta.url));
/** The videos of the list, each with the path of its bundle on the host. */
const BUNDLES: Readonly<Record<string, string>> = { "two-columns": "/b/k3j9/", "two-columns-short": "/b/p8x2/" };
const LIST = "/v/k3j9/site.json";

/** Waits until the build of the page is done, and plays. */
async function plays(page: Page): Promise<void> {
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 120_000 });
  await page.locator("main .play").click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
}

/** The JSON at `file`. */
const json = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, "utf8"));

test("a host fills the packed player's page with a list of two bundles at other paths, and both play", async ({
  page,
}) => {
  const player = await readFile(join(PLAYER, "aula-player.json"), "utf8");
  const version = String(Reflect.get(Object(JSON.parse(player)), "aula"));
  const base = `/players/${version}/`;
  // The list of the host: the site list of the fixtures, with the bundle of each video at its path
  // on the host, and each hosted file at the root of the host.
  const name = (await readdir(FIXTURES_SITE)).find((file) => /^site-[0-9a-f]+\.json$/.test(file));
  if (name == null) throw new Error(`the site in ${FIXTURES_SITE} has no site list`);
  const list = await json(join(FIXTURES_SITE, name));
  const paths: unknown = Reflect.get(Object(Reflect.get(Object(list), "right")), "paths");
  const videos: { id: string; bundle: string }[] = Reflect.get(Object(paths), "videos");
  for (const video of videos) video.bundle = BUNDLES[video.id] ?? "/nowhere/";
  const hostedFiles: { url: string }[] = Reflect.get(Object(paths), "hosted");
  for (const hosted of hostedFiles) hosted.url = `/${hosted.url}`;
  // The weight file and the voices of the site of the fixtures.
  const site = await readFile(join(FIXTURES_SITE, "index.html"), "utf8");
  const data: unknown = JSON.parse(
    /<script id="aula-page" type="application\/json">(.*?)<\/script>/.exec(site)?.[1] ?? "{}",
  );
  const weights: PinnedFile & { url: string } = Reflect.get(Object(data), "weights");
  const voices: string[] = Reflect.get(Object(data), "voices");

  const strings = uiStrings("en");
  const splash: [string, string][] = [
    ...Object.entries(strings.splash).flatMap(([key, text]): [string, string][] =>
      typeof text === "string" ? [[key, text]] : [],
    ),
    ["isolationError", strings.app.isolationError],
  ];
  const bag = {
    runStorage: memoryStorage(),
    assets: {
      ...packagedFiles((url) => readFile(url)),
      hosted: (file: PinnedFile) => Promise.resolve({ _tag: "Left" as const, left: `no hosted file (${file.name})` }),
    },
    tex: { sync: requireTex },
  };
  await using run = await videoRun(bag);
  const template = await readFile(join(PLAYER, "index.html"), "utf8");
  const html = getEngine(bag).site.playerPage(player, template, {
    title: "Finance",
    video: true,
    base,
    head: "",
    splash,
    data: {
      list: LIST,
      weightsUrl: `/${weights.url}`,
      weights: { host: weights.host, name: weights.name, bytes: weights.bytes, sha256: weights.sha256 },
      language: "en",
      voices,
    },
  });
  expect(html).not.toContain("{{aula:");

  const asked: string[] = [];
  await using host = await siteServer(PLAYER, (path, response) => {
    asked.push(path);
    if (path === LIST) {
      response.writeHead(200, fileHeaders("a.json"));
      response.end(JSON.stringify(list));
    } else if (path.startsWith(base) && path.endsWith("/")) {
      response.writeHead(200, fileHeaders("a.html"));
      response.end(html);
    } else if (path.startsWith(base)) {
      sendFile(response, join(PLAYER, path.slice(base.length)));
    } else if (path.startsWith("/aula-assets/")) {
      sendFile(response, join(FIXTURES_SITE, path));
    } else {
      const bundle = Object.entries(BUNDLES).find(([, at]) => path.startsWith(at));
      if (bundle == null) {
        response.writeHead(404);
        response.end();
      } else {
        sendFile(response, join(FIXTURES_SITE, bundle[0], path.slice(bundle[1].length)));
      }
    }
    return true;
  });
  for (const [id, at] of Object.entries(BUNDLES)) {
    await page.goto(`${host.url}${base.slice(1)}${id}/`);
    await plays(page);
    expect(asked).toContain(`${at}aula-bundle.json`);
  }
  expect(asked.filter((path) => path.startsWith("/two-columns"))).toEqual([]);
});
