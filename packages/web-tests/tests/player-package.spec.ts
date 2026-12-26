import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { hostPage, plays } from "../host-page.ts";
import { fileHeaders, sendFile, siteServer } from "../site-server.ts";
import { FIXTURES_SITE } from "../sites.ts";

// The page of a video as a host of players uses it: the host serves the files of the player at a
// path of its own, gives the page the paths of the host, and writes a list of videos whose bundles are at other
// paths. The page and each file are the ones of the site of the fixtures.

/** The videos of the list, each with the path of its bundle on the host. */
const BUNDLES: Readonly<Record<string, string>> = { "two-columns": "/b/k3j9/", "embed-clip": "/b/p8x2/" };
const LIST = "/v/k3j9/site.json";

test("a host gives the page of a video a list of two bundles at other paths, and both play", async ({ page }) => {
  const base = "/player/";
  const { list, html } = await hostPage({
    base,
    list: LIST,
    bundles: BUNDLES,
    hosted: "/aula-cdn/",
    mix: "/aula-mix/",
  });
  const asked: string[] = [];
  await using host = await siteServer(FIXTURES_SITE, (path, response) => {
    asked.push(path);
    if (path === LIST) {
      response.writeHead(200, fileHeaders("a.json"));
      response.end(JSON.stringify(list));
    } else if (path.startsWith(base) && path.endsWith("/")) {
      response.writeHead(200, fileHeaders("a.html"));
      response.end(html);
    } else if (path.startsWith(base)) {
      sendFile(response, join(FIXTURES_SITE, path.slice(base.length)));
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
