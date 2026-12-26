import { expect } from "@playwright/test";

import { CATALOG, isG2pFile, isHosted, SITE_WEIGHTS } from "../hosts.ts";
import { press, twiceSpeed } from "../controls.ts";
import { test } from "../test.ts";

// A site that `aula build --copy-cdn` made of a project with music (sites.ts, #958). The test
// blocks the hosts of aula: the page loads aula-voice's weight file and the stems of the bed from
// the site, and plays the video to its end with the real voice.

test("with the hosts of aula blocked, the page loads the voice and the music from the site and plays the video", async ({
  context,
  page,
}) => {
  const blocked: string[] = [];
  await context.route(
    (url) => isHosted(url.href),
    async (route) => {
      blocked.push(route.request().url());
      await route.abort("blockedbyclient");
    },
  );
  // A route sees the requests of the page's workers too: the stems load in the paint worker.
  const fromSite: string[] = [];
  await context.route(
    (url) => url.pathname.startsWith("/aula-cdn/"),
    async (route) => {
      fromSite.push(new URL(route.request().url()).pathname.slice(1));
      await route.continue();
    },
  );
  await page.goto("/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 3 * 60_000 });
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
  await twiceSpeed(page);
  await expect(main).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(blocked).toEqual([]);
  expect(fromSite).toContain(SITE_WEIGHTS);
  // The build read the text: the page needs no G2P.
  expect(fromSite.filter((file) => isG2pFile(`/${file}`))).toEqual([]);
  expect(fromSite.filter((file) => file.endsWith(".wav"))).toHaveLength(
    CATALOG.tracks.find((track) => track.id === "major-125")?.instruments.length ?? 0,
  );
});
