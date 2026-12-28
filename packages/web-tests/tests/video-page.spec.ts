import { expect, type Page } from "@playwright/test";

import type { VideoProps } from "../../aula-cloud-client/src/generated/contract.ts";
import { type App, appServer, buildApp } from "../app-server.ts";
import { ALL_SOUNDS, mediaServer, VIDEO } from "../hosted-media.ts";
import { test } from "../test.ts";

// The layout of the page of a video in the web app of aula-cloud, with the real player in its frame. A browser decides which
// part of a page the wheel moves, so it runs in each one.

/** The URL is not a literal: TypeScript does not check the React files of the Storybook with the options of this package. */
const { videoTypical }: { videoTypical: VideoProps } = await import(
  new URL("../../aula-storybook/src/cloud/fixtures.ts", import.meta.url).href
);
const PAGE = "/acme/v/3q2-7wAAECk0NTY3ODkxMg";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await buildApp();
});

/** How much longer than the window the document of `page` is. */
const longer = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

for (const [screen, viewport] of [
  ["a wide screen", { width: 1280, height: 800 }],
  ["a phone", { width: 390, height: 844 }],
] as const) {
  test(`in the Article and the Markdown of a video, only the text scrolls, on ${screen}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const app: App = { version: "1.0.0", visits: [] };
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      () => true,
      ALL_SOUNDS,
    );
    const props = (): VideoProps => ({ ...videoTypical, frame: `${media.url}${VIDEO}/` });
    await using server = await appServer(app, { [PAGE]: { component: "Video", props } }, () => true);
    appUrl = server.url;
    await page.goto(new URL(PAGE, server.url).href);
    const player = page.frameLocator("main iframe");
    const root = player.locator("html");
    await expect(player.locator("main")).toHaveAttribute("data-working", "false", { timeout: 30_000 });
    await root.evaluate((html) => {
      html.dataset["mark"] = "the first load";
    });
    const issues = page.getByRole("region", { name: "Issues", exact: true });
    const frame = page.locator("main iframe");
    await expect(issues).toBeVisible();
    expect(await longer(page)).toBeGreaterThan(0);

    for (const view of ["Article", "Markdown"]) {
      await player.getByRole("tab", { name: view, exact: true }).click();
      await expect(issues).toBeHidden();
      expect(await longer(page), view).toBeLessThanOrEqual(0);
      const box = await frame.boundingBox();
      if (box == null) throw new Error("the page has no frame");
      expect(box.y + box.height, view).toBe(viewport.height);
      // The wheel moves the text to its end, and not the page.
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const left = () => root.evaluate((html) => html.scrollHeight - html.clientHeight - html.scrollTop);
      expect(await left(), view).toBeGreaterThan(100);
      await expect(async () => {
        await page.mouse.wheel(0, 2000);
        expect(await left()).toBeLessThan(2);
      }).toPass({ timeout: 10_000 });
      expect(await page.evaluate(() => window.scrollY), view).toBe(0);
    }

    await player.getByRole("tab", { name: "Video", exact: true }).click();
    await expect(issues).toBeVisible();
    const [above, below] = [await frame.boundingBox(), await issues.boundingBox()];
    expect(below?.y).toBeGreaterThanOrEqual((above?.y ?? 0) + (above?.height ?? 0));
    await expect(root).toHaveAttribute("data-mark", "the first load");
    expect(app.visits).toEqual([]);
  });
}
