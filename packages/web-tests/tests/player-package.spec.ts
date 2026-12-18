import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import { hostPage, plays } from "../host-page.ts";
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

test("a host fills the packed player's page with a list of two bundles at other paths, and both play", async ({
  page,
}) => {
  const manifest: unknown = JSON.parse(await readFile(join(PLAYER, "aula-player.json"), "utf8"));
  const base = `/players/${String(Reflect.get(Object(manifest), "aula"))}/`;
  const { list, html } = await hostPage(PLAYER, { base, list: LIST, bundles: BUNDLES, hosted: "/aula-assets/" });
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
