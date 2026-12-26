import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import { hostPage, plays } from "../host-page.ts";
import { fileHeaders, sendFile, siteServer } from "../site-server.ts";
import { FIXTURES_SITE } from "../sites.ts";

// The built page (packages/aula-cli/web/site/) as a host of players uses it: the host serves the
// player at its own path, fills its `index.html` with `player-page` of the engine, and writes a
// list of videos whose bundles are at other paths. The bundles, the saved files and the hosted files are the ones
// of the site of the fixtures.

const PLAYER = fileURLToPath(new URL("../../aula-cli/web/site/", import.meta.url));
/** The videos of the list, each with the path of its bundle on the host. */
const BUNDLES: Readonly<Record<string, string>> = { "two-columns": "/b/k3j9/", "embed-clip": "/b/p8x2/" };
const LIST = "/v/k3j9/site.json";

test("a host fills the built page with a list of two bundles at other paths, and both play", async ({ page }) => {
  const base = "/player/";
  const { list, html } = await hostPage(PLAYER, {
    base,
    list: LIST,
    bundles: BUNDLES,
    hosted: "/aula-cdn/",
    mix: "/aula-mix/",
  });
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
    } else if (path.startsWith("/aula-cdn/") || path.startsWith("/aula-mix/")) {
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
  for (const id of Object.keys(BUNDLES)) {
    await page.goto(`${host.url}${base.slice(1)}${id}/`);
    await plays(page);
  }
  // A bundle has only the clips of its video.
  await expect.poll(() => asked.some((path) => path.startsWith("/b/p8x2/media/")), { timeout: 60_000 }).toBe(true);
  expect(asked.filter((path) => Object.keys(BUNDLES).some((id) => path.startsWith(`/${id}/`)))).toEqual([]);
});
