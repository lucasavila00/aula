import { expect, test } from "@playwright/test";

import { assetPath, SITE_ASSETS } from "../../aula-narration/src/assets.ts";
import { AULA_VOICE_WEIGHTS } from "../../aula-narration/src/aula-voice.ts";
import { MUSIC_LIBRARY } from "../../aula-narration/src/music.ts";
import { isHosted } from "../hosts.ts";
import { press, twiceSpeed } from "../controls.ts";

// A site that `aula site --copy-assets` made of a project with music (sites.ts, #958). The test
// blocks the hosts of aula: the page loads aula-voice's weight file and the stems of the bed from
// the site, and plays the video to its end with the real narrator. This test uses Playwright's own
// `test`, which does not serve the hosts (test.ts).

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
  // A route sees the requests of the page's workers too: the stems load in the build's worker.
  const fromSite: string[] = [];
  await context.route(
    (url) => url.pathname.startsWith(`/${SITE_ASSETS}`),
    async (route) => {
      fromSite.push(new URL(route.request().url()).pathname.slice(`/${SITE_ASSETS}`.length));
      await route.continue();
    },
  );
  await page.goto("/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
  await twiceSpeed(page);
  await expect(main).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(blocked).toEqual([]);
  expect(fromSite).toContain(assetPath(AULA_VOICE_WEIGHTS));
  expect(fromSite.filter((file) => file.endsWith(".wav"))).toHaveLength(MUSIC_LIBRARY.instruments.length);
});
