import { expect, type Page } from "@playwright/test";

import type { ErrorProps, VideoProps, WatchProps } from "aula-cloud-client/contract";
import type { AfterVideo, ListedVideo, VideoPlaylist } from "aula-contract";
import { type App, appServer } from "../app-server.ts";
import { ALL_SOUNDS, listedVideo, mediaServer, SECOND, THIRD, VIDEO } from "../hosted-media.ts";
import { test } from "../test.ts";

// The layout of the page of a video in the web app of aula-cloud, with the real player in its frame. A browser decides which
// part of a page a finger moves, so that test runs in each one.

/** The name is not a literal of the import: TypeScript does not check the React files of the Storybook with the options of this package. */
const {
  errorNotFound,
  videoTypical,
  watchListed,
}: { errorNotFound: ErrorProps; videoTypical: VideoProps; watchListed: WatchProps } = await import(
  import.meta.resolve("aula-storybook/cloud/fixtures")
);
const PAGE = "/acme/v/3q2-7wAAECk0NTY3ODkxMg";

/** The next video of the page, with the files of the media server at `media`. */
const nextVideo = (media: string): ListedVideo => ({
  ...listedVideo(media, SECOND, "/acme/v/the-next-one"),
  title: "Compound interest",
});

/** The playlist of the page, whose video has the files of the media server at `media`. */
const playlistWith = (media: string, after: AfterVideo<ListedVideo>): VideoPlaylist<ListedVideo> => ({
  title: "Money",
  videos: [listedVideo(media, VIDEO, PAGE), ...(after.type === "video" ? [after.next] : [])],
  after,
});

/** How much longer than the window the document of `page` is. */
const longer = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

for (const [screen, viewport, only] of [
  ["a wide screen", { width: 1280, height: 800 }, "@chromium"],
  ["a phone", { width: 390, height: 844 }, ""],
] as const) {
  test(
    `in the Article and the Markdown of a video, only the text scrolls, on ${screen}`,
    { tag: only === "" ? [] : only },
    async ({ page }) => {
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
        playlist: playlistWith(media.url, { type: "video", number: 4, next: nextVideo(media.url) }),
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
    },
  );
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
  ((next: ListedVideo) => AfterVideo<ListedVideo> | null | undefined) | null | undefined,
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
    const props = (): WatchProps => {
      const comes = after?.(nextVideo(media.url));
      return { ...watchListed, playlist: comes && playlistWith(media.url, comes), frame };
    };
    const nextProps = (): WatchProps => ({ ...watchListed, playlist: null, frame: nextVideo(media.url).frame });
    await using server = await appServer(
      app,
      { [PAGE]: { component: "Watch", props }, "/acme/v/the-next-one": { component: "Watch", props: nextProps } },
      () => true,
    );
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
    const autoplay = player.getByRole("switch", { name: "Autoplay", exact: true });
    await expect(autoplay).toHaveCount(text == null || text.startsWith("Congratulations") ? 0 : 1);
    if (text == null) {
      await expect(player.locator(".end-screen")).toHaveCount(0);
      await expect(player.locator(".playlist")).toHaveCount(0);
      return;
    }
    const link = end.getByRole("link");
    if (!text.startsWith("Congratulations")) await end.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(end).toHaveText(text);
    if (text.startsWith("Congratulations")) {
      await expect(link).toHaveCount(0);
      return;
    }
    await link.click();
    await expect(page).toHaveURL(new URL("/acme/v/the-next-one", server.url).href);
  });
}

// A page can play sound only after a click in it. A browser of a test can play without a click, so the proof is that the
// document of the player stays the same.
test(
  "a click on the next video plays it in the same document of the player; Back, Forward and a reload open a video paused",
  { tag: "@chromium" },
  async ({ page }) => {
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      () => true,
      ALL_SOUNDS,
    );
    const videos = [VIDEO, SECOND, THIRD].map((id, at) => {
      const link = `/acme/v/key-${String(at)}`;
      const listed = listedVideo(`${media.url}key-${String(at)}/`, id, link);
      return { ...listed, name: listed.title, title: `Video ${String(at + 1)}` };
    });
    const app: App = { version: "1.0.0", visits: [] };
    const listed = videos.map(({ name: _, ...one }) => one);
    const pages = videos.map(({ link, frame, title }, at) => {
      const next = listed[at + 1];
      const props = (): VideoProps => ({
        ...videoTypical,
        linkId: `key-${String(at)}`,
        title,
        head: { ...videoTypical.head, title },
        playlist: {
          title: "Loans",
          videos: listed,
          after: next == null ? { type: "end", playlist: "Loans" } : { type: "video", number: at + 2, next },
        },
        frame,
      });
      return [link, { component: "Video", props }] as const;
    });
    await using server = await appServer(app, Object.fromEntries(pages), () => true);
    appUrl = server.url;

    const player = page.frameLocator("main iframe");
    const main = player.locator("main");
    const root = player.locator("html");
    const write = player.getByRole("button", { name: "New issue", exact: true });
    const list = player.getByRole("navigation", { name: "Loans", exact: true });
    const time = async (): Promise<number> => Number(await player.locator("main .seek").inputValue());
    const shows = async (at: number, playback: "playing" | "paused"): Promise<void> => {
      await expect(page).toHaveURL(new URL(videos[at]?.link ?? "", server.url).href);
      await expect(page).toHaveTitle(`Video ${String(at + 1)}`);
      await expect(player.locator(".video-title")).toHaveText(videos[at]?.name ?? "");
      await expect(list.locator("[aria-current]")).toHaveText(`Video ${String(at + 1)}`);
      await expect(list.locator(".place").filter({ visible: true })).toHaveText(`${String(at + 1)} of 3`);
      await expect(main).toHaveAttribute("data-working", "false", { timeout: 30_000 });
      await expect(main).toHaveAttribute("data-playback", playback);
      await expect(write).toHaveCount(1);
    };
    /** Opens the next video at the end of the one that plays. */
    const clickNext = async (title: string): Promise<void> => {
      await player.locator("main .seek").press("End");
      await expect(main).toHaveAttribute("data-playback", "ended");
      await player.locator(".end-screen").getByRole("link", { name: title }).click();
    };
    /** The video plays. The title of the next video comes before its first frame, which writes the time and the state. */
    const goesOn = async (): Promise<void> => {
      await expect(main).toHaveAttribute("data-playback", "playing");
      const before = await time();
      await expect.poll(time).toBeGreaterThan(before + 0.5);
    };

    await page.goto(new URL(videos[0]?.link ?? "", server.url).href);
    await shows(0, "paused");
    const src = await page.locator("main iframe").getAttribute("src");
    const steps = await page.evaluate(() => history.length);
    await root.evaluate((html) => {
      html.dataset["mark"] = "the first load";
    });
    await main.locator(".player").hover({ position: { x: 8, y: 8 } });
    await player.locator("main .play").click();

    // The player does not wait for the web app.
    const { promise: answered, resolve: answer } = Promise.withResolvers<void>();
    await page.route(new URL(videos[1]?.link ?? "", server.url).href, async (route) => {
      await answered;
      await route.continue();
    });
    await clickNext("Video 2");
    await expect(player.locator(".video-title")).toHaveText(videos[1]?.name ?? "");
    await goesOn();
    await expect(page).toHaveTitle("Video 1");
    await expect(write).toHaveCount(0);
    await expect(player.locator(".end-screen")).toHaveCount(0);
    answer();
    await shows(1, "playing");
    await goesOn();

    // At the end of the article too.
    await player.getByRole("tab", { name: "Article", exact: true }).click();
    await player.locator(".article").getByRole("link", { name: "Video 3" }).click();
    await shows(2, "playing");
    await goesOn();
    await expect(root).toHaveAttribute("data-mark", "the first load");
    expect(await page.locator("main iframe").getAttribute("src")).toBe(src);
    // One entry for each video, and one for the article.
    expect(await page.evaluate(() => history.length)).toBe(steps + 3);
    expect(app.visits).toEqual([videos[1]?.link, videos[2]?.link]);

    // A frame that loads again has the video of the page, and the web app tells it all again.
    await root.evaluate(() => {
      location.reload();
    });
    await expect(root).not.toHaveAttribute("data-mark");
    await shows(2, "paused");

    await page.evaluate(() => {
      history.go(-3);
    });
    await shows(0, "paused");
    await page.goForward();
    await shows(1, "paused");
    await page.reload();
    await shows(1, "paused");
  },
);

test("a next video that does not load does not stop this one: only when the countdown opens it, the player shows the error @chromium", async ({
  page,
}) => {
  await page.clock.install();
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    ALL_SOUNDS,
  );
  const next = nextVideo(media.url);
  const props = (): VideoProps => ({
    ...videoTypical,
    playlist: playlistWith(media.url, { type: "video", number: 2, next }),
    frame: `${media.url}${VIDEO}/`,
  });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [PAGE]: { component: "Video", props } },
    () => true,
  );
  appUrl = server.url;
  let asked = 0;
  await page.route(`${next.frame}start.json`, async (route) => {
    asked++;
    await route.fulfill({ status: 404 });
  });
  await page.goto(new URL(PAGE, server.url).href);
  const player = page.frameLocator("main iframe");
  const main = player.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 30_000 });
  await expect(player.getByRole("switch", { name: "Autoplay", exact: true })).toBeVisible();
  // The player asks for it only near the end.
  expect(asked).toBe(0);
  await main.locator(".player").hover({ position: { x: 8, y: 8 } });
  await player.locator("main .play").click();
  await player.locator("main .seek").press("End");
  const end = player.locator(".end-screen").filter({ visible: true });
  await expect(end).toContainText("Up next in");
  await expect(end.getByRole("link", { name: next.title })).toBeVisible();
  await expect.poll(() => asked).toBe(1);
  await page.clock.fastForward(11_000);
  await expect(player.getByText("The app stopped because of an error.")).toBeVisible();
  expect(asked).toBe(2);
});

test(
  "at the end of the countdown, the next video plays in the same document of the player, and the page follows",
  { tag: "@chromium" },
  async ({ page }) => {
    await page.clock.install();
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      () => true,
      ALL_SOUNDS,
    );
    const next = nextVideo(media.url);
    const at = (title: string, playlist: VideoPlaylist<ListedVideo> | null | undefined, frame: string) => ({
      component: "Video" as const,
      props: (): VideoProps => ({ ...videoTypical, title, head: { ...videoTypical.head, title }, playlist, frame }),
    });
    const app: App = { version: "1.0.0", visits: [] };
    await using server = await appServer(
      app,
      {
        [PAGE]: at("Money", playlistWith(media.url, { type: "video", number: 2, next }), `${media.url}${VIDEO}/`),
        [next.link]: at(next.title, null, next.frame),
      },
      () => true,
    );
    appUrl = server.url;
    await page.goto(new URL(PAGE, server.url).href);
    const player = page.frameLocator("main iframe");
    const main = player.locator("main");
    await expect(main).toHaveAttribute("data-working", "false", { timeout: 30_000 });
    await player.locator("html").evaluate((html) => {
      html.dataset["mark"] = "the first load";
    });
    await main.locator(".player").hover({ position: { x: 8, y: 8 } });
    await player.locator("main .play").click();
    await player.locator("main .seek").press("End");
    await expect(player.locator(".end-screen")).toContainText("Up next in");
    await page.clock.fastForward(11_000);
    await expect(page).toHaveURL(new URL(next.link, server.url).href);
    await expect(page).toHaveTitle(next.title);
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
    await expect(player.locator("html")).toHaveAttribute("data-mark", "the first load");
    expect(app.visits).toEqual([next.link]);
  },
);

test(
  "a click on a video of the playlist plays it in the same document of the player, and Back opens the one before paused",
  { tag: "@chromium" },
  async ({ page }) => {
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      () => true,
      ALL_SOUNDS,
    );
    const videos = [VIDEO, SECOND, THIRD].map((id) => listedVideo(media.url, id, `/acme/v/${id}`));
    const app: App = { version: "1.0.0", visits: [] };
    const pages = videos.map(({ link, title, frame }, at) => {
      const next = videos[at + 1];
      const props = (): VideoProps => ({
        ...videoTypical,
        title,
        head: { ...videoTypical.head, title },
        playlist: {
          title: "Loans",
          videos,
          after: next == null ? { type: "end", playlist: "Loans" } : { type: "video", number: at + 2, next },
        },
        frame,
      });
      return [link, { component: "Video", props }] as const;
    });
    await using server = await appServer(app, Object.fromEntries(pages), () => true);
    appUrl = server.url;
    const [first, , third] = videos;
    if (first == null || third == null) throw new Error("the playlist has no third video");

    const player = page.frameLocator("main iframe");
    const main = player.locator("main");
    const root = player.locator("html");
    const list = player.getByRole("navigation", { name: "Loans", exact: true });
    const row = (title: string) => list.getByRole("link", { name: title });
    const shows = async (one: typeof first, position: string, playback: "playing" | "paused"): Promise<void> => {
      await expect(page).toHaveURL(new URL(one.link, server.url).href);
      await expect(page).toHaveTitle(one.title);
      await expect(player.locator(".video-title")).toHaveText(one.title);
      await expect(list.locator("[aria-current]")).toHaveText(one.title);
      await expect(list.locator(".place").filter({ visible: true })).toHaveText(position);
      await expect(main).toHaveAttribute("data-working", "false", { timeout: 30_000 });
      await expect(main).toHaveAttribute("data-playback", playback);
    };

    await page.goto(new URL(first.link, server.url).href);
    await shows(first, "1 of 3", "paused");
    await expect(row(third.title)).toHaveAttribute("href", new URL(third.link, server.url).href);
    await root.evaluate((html) => {
      html.dataset["mark"] = "the first load";
    });
    // The page of a host knows nothing of the third video: a slow answer shows in its row.
    const { promise: answered, resolve: answer } = Promise.withResolvers<void>();
    await page.route(`${third.frame}start.json`, async (route) => {
      await answered;
      await route.continue();
    });
    await row(third.title).click();
    await expect(row(third.title).getByLabel("Loading")).toBeVisible();
    await expect(page).toHaveTitle(first.title);
    // A click on the video of the page before the answer: that one plays, and nothing waits.
    await row(first.title).click();
    await expect(list.getByLabel("Loading")).toHaveCount(0);
    await shows(first, "1 of 3", "playing");
    await row(third.title).click();
    await expect(row(third.title).getByLabel("Loading")).toBeVisible();
    answer();
    await shows(third, "3 of 3", "playing");
    const time = async (): Promise<number> => Number(await main.locator(".seek").inputValue());
    const before = await time();
    await expect.poll(time).toBeGreaterThan(before + 0.5);
    await expect(root).toHaveAttribute("data-mark", "the first load");
    expect(app.visits).toEqual([third.link]);

    await page.goBack();
    await shows(first, "1 of 3", "paused");

    // The web app opens only a video that its server gave.
    await root.evaluate((_, target) => {
      parent.postMessage({ type: "aula-video", localId: "not-of-the-playlist" }, target);
    }, new URL(server.url).origin);
    await root.evaluate(() => new Promise(requestAnimationFrame));
    await shows(first, "1 of 3", "paused");
  },
);

test("when the server refuses the next video, the page is the error page, with no player @chromium", async ({
  page,
}) => {
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    ALL_SOUNDS,
  );
  const next = nextVideo(media.url);
  const props = (): VideoProps => ({
    ...videoTypical,
    playlist: playlistWith(media.url, { type: "video", number: 2, next }),
    frame: `${media.url}${VIDEO}/`,
  });
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    {
      [PAGE]: { component: "Video", props },
      [next.link]: { component: "Error", props: () => errorNotFound, status: 404 },
    },
    () => true,
  );
  appUrl = server.url;
  await page.goto(new URL(PAGE, server.url).href);
  const player = page.frameLocator("main iframe");
  await expect(player.locator("main")).toHaveAttribute("data-working", "false", { timeout: 30_000 });
  await player.getByRole("tab", { name: "Slides", exact: true }).click();
  await expect(player.locator(".slides")).toBeVisible();
  await page.keyboard.press("End");
  await player.locator(".end-screen").getByRole("link", { name: next.title }).click();
  await expect(page.getByRole("heading", { name: "Error 404" })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const [name, after, place] of [
    ["with nothing after the video, the button in the middle is Watch again", null, ".center"],
    ["with the message, Watch again is in the bar", { type: "end", playlist: "Loans" }, ".controls"],
  ] satisfies [string, AfterVideo<ListedVideo> | null | undefined, string][]) {
    test(`at the end of a video of aula-cloud: ${name} @chromium`, async ({ page }) => {
      let appUrl = "";
      await using media = await mediaServer(
        () => appUrl,
        () => true,
        ALL_SOUNDS,
      );
      const props = (): WatchProps => ({
        ...watchListed,
        playlist: after && playlistWith(media.url, after),
        frame: `${media.url}${VIDEO}/`,
      });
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

test(
  "the page of a video whose frame the browser refuses shows an error, and a player that starts late takes its place",
  { tag: "@chromium" },
  async ({ page }) => {
    await page.clock.install();
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      () => true,
      ALL_SOUNDS,
    );
    const frame = `${media.url}${VIDEO}/`;
    const props = (): VideoProps => ({ ...videoTypical, playlist: null, frame });
    await using server = await appServer(
      { version: "1.0.0", visits: [] },
      { [PAGE]: { component: "Video", props } },
      () => true,
    );
    appUrl = server.url;
    await page.route(frame, (route) => route.fulfill({ headers: { "X-Frame-Options": "DENY" }, body: "" }));
    await page.goto(new URL(PAGE, server.url).href);
    const error = page.locator("main").getByRole("alert");
    await expect(page.locator("main iframe")).toBeVisible();
    await expect(error).toHaveCount(0);
    await page.clock.runFor(10_000);
    await expect(error).toHaveText("The video did not start. Load the page again.");
    await page.unroute(frame);
    await page.locator("main iframe").evaluate((element: HTMLIFrameElement, src) => {
      element.src = src;
    }, frame);
    await expect(error).toHaveCount(0);
    await expect(page.frameLocator("main iframe").locator("main")).toBeAttached({ timeout: 10_000 });
  },
);
