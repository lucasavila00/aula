import { expect, type Page } from "@playwright/test";

import type { VideoProps, WatchProps } from "aula-cloud-client/contract";
import type { AfterVideo, NextVideo } from "aula-contract";
import { type App, appServer } from "../app-server.ts";
import { ALL_SOUNDS, mediaServer, VIDEO, videoStart } from "../hosted-media.ts";
import { test } from "../test.ts";

// The layout of the page of a video in the web app of aula-cloud, with the real player in its frame. A browser decides which
// part of a page the wheel moves, so it runs in each one.

/** The name is not a literal of the import: TypeScript does not check the React files of the Storybook with the options of this package. */
const { videoTypical, watchListed }: { videoTypical: VideoProps; watchListed: WatchProps } = await import(
  import.meta.resolve("aula-storybook/cloud/fixtures")
);
const PAGE = "/acme/v/3q2-7wAAECk0NTY3ODkxMg";

/** The next video of the page, with the files of the media server at `media`. */
const nextVideo = (media: string): NextVideo => {
  const { files, player } = videoStart(media);
  return { title: "Compound interest", link: "/acme/v/the-next-one", files, player };
};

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
    const props = (): VideoProps => ({
      ...videoTypical,
      after: { type: "video", number: 4, next: nextVideo(media.url) },
      frame: `${media.url}${VIDEO}/`,
    });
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

// What the server sends for each project and person: pages/tests/ of crates/aula-cloud-bff. An embed is the page of the player
// in a page that sends nothing to it.
for (const [name, after, text] of [
  ["the next video", (next) => ({ type: "video", number: 4, next }), "Next4. Compound interest"],
  ["the next playlist", (next) => ({ type: "playlist", playlist: "Loans", next }), "LoansCompound interest"],
  ["the message", () => ({ type: "end", playlist: "Loans" }), "Congratulations!That was the last video of Loans."],
  ["nothing on the page of an unlisted project with no sign-in", () => null, null],
  ["nothing in an embed", null, null],
] satisfies [
  string,
  ((next: NextVideo) => AfterVideo<NextVideo> | null | undefined) | null | undefined,
  string | null | undefined,
][]) {
  test(`at the end of a video of aula-cloud: ${name} @chromium`, async ({ page }) => {
    const app: App = { version: "1.0.0", visits: [] };
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      () => true,
      ALL_SOUNDS,
    );
    const frame = `${media.url}${VIDEO}/`;
    const props = (): WatchProps => ({ ...watchListed, after: after?.(nextVideo(media.url)), frame });
    await using server = await appServer(app, { [PAGE]: { component: "Watch", props } }, () => true);
    appUrl = server.url;
    await page.goto(after == null ? frame : new URL(PAGE, server.url).href);
    const player = after == null ? page.mainFrame() : page.frameLocator("main iframe");
    const main = player.locator("main");
    await expect(main).toHaveAttribute("data-working", "false", { timeout: 30_000 });
    await main.locator(".player").hover({ position: { x: 8, y: 8 } });
    await player.locator("main .play").click();
    await player.locator("main .seek").press("End");
    await expect(main).toHaveAttribute("data-playback", "ended");
    await expect(player.locator("main .play")).toHaveAccessibleName("Watch again");
    const end = player.locator(".end-screen").filter({ visible: true });
    if (text == null) {
      await expect(player.locator(".end-screen")).toHaveCount(0);
      return;
    }
    await expect(end).toHaveText(text);
    const link = end.getByRole("link");
    if (text.startsWith("Congratulations")) {
      await expect(link).toHaveCount(0);
      return;
    }
    // The link opens the page of the video in the window, not in the frame.
    await link.click();
    await expect(page).toHaveURL(new URL("/acme/v/the-next-one", server.url).href);
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const [name, after, place] of [
    ["with nothing after the video, the button in the middle is Watch again", null, ".center"],
    ["with the message, Watch again is in the bar", { type: "end", playlist: "Loans" }, ".controls"],
  ] satisfies [string, AfterVideo<NextVideo> | null | undefined, string][]) {
    test(`at the end of a video of aula-cloud: ${name} @chromium`, async ({ page }) => {
      let appUrl = "";
      await using media = await mediaServer(
        () => appUrl,
        () => true,
        ALL_SOUNDS,
      );
      const props = (): WatchProps => ({ ...watchListed, after, frame: `${media.url}${VIDEO}/` });
      await using server = await appServer(
        { version: "1.0.0", visits: [] },
        { [PAGE]: { component: "Watch", props } },
        () => true,
      );
      appUrl = server.url;
      await page.goto(new URL(PAGE, server.url).href);
      const player = page.frameLocator("main iframe");
      const main = player.locator("main");
      await expect(main).toHaveAttribute("data-working", "false", { timeout: 30_000 });
      await player.locator(".center-play").tap();
      await player.locator("main .seek").press("End");
      await expect(main).toHaveAttribute("data-playback", "ended");
      const again = player.getByRole("button", { name: "Watch again", exact: true });
      await expect(again).toHaveCount(1);
      await expect(player.locator(place).getByRole("button", { name: "Watch again", exact: true })).toBeVisible();
      await expect(again.locator("svg:visible")).toHaveClass(/icon-watch-again/);
      await again.tap();
      await expect(main).toHaveAttribute("data-playback", "playing");
    });
  }
});
