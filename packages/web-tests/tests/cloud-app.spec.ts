import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { text as readText } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { expect, type Frame, type Page, test } from "@playwright/test";

import { type HostData, MIX_FILE, type SiteMix, type VideoTimes } from "aula-engine/contract";

import type {
  ActivityProps,
  BranchProps,
  Card,
  CodeProps,
  CommitsProps,
  VersionProps,
  VideoProps,
  VideoSentence,
  Watched,
} from "../../aula-cloud-client/src/generated/contract.ts";
import { MODE_SCRIPT } from "../../aula-cloud-client/src/appearance.ts";
import { clockOf } from "../../aula-cloud-client/src/clock.ts";
import { pickSetting, press, twiceSpeed } from "../controls.ts";
import { isG2pFile } from "../hosts.ts";
import { playerChunk } from "../site-names.ts";
import { partOf, plainHeaders, sendFile, siteServer } from "../site-server.ts";
import { HOSTED_MIX, HOSTED_SITE } from "../sites.ts";

// The web app and the card of aula-cloud when a file is missing (ADR 43). The server here is only
// the Inertia protocol, the files of the web app and the host of a chat, with the pages of the
// Storybook. The media origin is a second server, with a built site and its real player.
// cloud.spec.ts tests the real server.

const CLIENT = fileURLToPath(new URL("../../aula-cloud-client/", import.meta.url));
const CODE = "/projects/demo-videos/code";
const VIDEO = "a-late-video";
const VIDEO_PAGE = `/r/demo-videos/${VIDEO}/`;
/** The pages of the Storybook. The URL is not a literal: TypeScript does not check the React files
 * of that package with the options of this one. */
const FIXTURES = new URL("../../aula-storybook/src/cloud/fixtures.ts", import.meta.url).href;
const {
  branchChanges,
  codeFileWriter,
  commitsMoreWriter,
  storyHttp,
  versionTypicalWriter,
  videoOfOpenDraft,
  videoTypical,
}: {
  branchChanges: BranchProps;
  codeFileWriter: CodeProps;
  commitsMoreWriter: CommitsProps;
  storyHttp: (input: URL) => Promise<Response>;
  versionTypicalWriter: VersionProps;
  videoOfOpenDraft: VideoProps;
  videoTypical: VideoProps;
} = await import(FIXTURES);
const { card: publishedCard }: { card: Card } = await import(
  new URL("../../aula-storybook/src/happy-path/cards.ts", import.meta.url).href
);

/** The page with a comment on the last sentence of the second chapter. */
const COMMENTED = videoTypical.sentences.findLast((one) => one.chapterNumber === 2);
const videoComments: VideoProps = {
  ...videoTypical,
  comments: [
    {
      id: "a4c81f37-6b1d-4e8a-a3f7-2c90d5e41b86",
      video: videoTypical.video,
      chapter: COMMENTED?.chapter ?? "",
      sentence: COMMENTED?.text ?? "",
      text: "Say it slowly.",
      person: "ben@example.com",
      platform: "web",
      time: "2026-12-18T09:20:00.000Z",
      place: { chapter: COMMENTED?.chapter ?? "", number: COMMENTED?.number ?? 0, seconds: null },
      fixed: false,
    },
  ],
};

/** The time of that comment with the voice `voice`. */
const timeWith = (voice: string): string => clockOf(COMMENTED?.starts[voice]);

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await promisify(execFile)("pnpm", ["--dir", CLIENT, "build"]);
});

/** Whether the server has the file at `path` now. */
type Has = (path: string) => boolean;

/** The headers of a file of the media origin: the card reads it from an opaque origin, and the web
 * app shows a page in a frame. */
const mediaHeaders = (file: string) => ({
  ...plainHeaders(file),
  "Access-Control-Allow-Origin": "*",
  "Cross-Origin-Resource-Policy": "cross-origin",
});

/** What the answer to the request of a part of a final sound waits for, on a media origin that has them. With `head`, its
 * first bytes do not wait. */
interface Heard {
  head: number;
  rest: (part: { file: string; first: number; last: number }) => Promise<void>;
}

/** A media origin that has the times of the videos, and no sound. */
const NO_SOUND = null;

/** The prebuilt voice of the media origin. */
const PREBUILT = "aula/george";

/** The media origin: the site of `HOSTED_SITE` as aula-cloud serves it to the web app at `app`. The answer to
 * a grant is a redirect to the same URL with no grant. */
const mediaServer = async (app: () => string, has: Has, heard: Heard | null | undefined) => {
  const mix: SiteMix = JSON.parse(readFileSync(join(HOSTED_MIX, MIX_FILE), "utf8"));
  const times = mix.videos[VIDEO]?.[PREBUILT] ?? "";
  return siteServer(HOSTED_SITE, (path, response, request) => {
    const { search } = new URL(request.url ?? "/", "http://media.test");
    if (search.startsWith("?grant=")) {
      const rest = search.replace(/^\?grant=\d+&?/, "");
      response.writeHead(302, { ...mediaHeaders(path), Location: rest === "" ? path : `${path}?${rest}` });
      response.end();
      return true;
    }
    if (path === "/aula-host.json") {
      const host: HostData = {
        app: new URL(app()).origin,
        prebuilt: {
          videos: { [VIDEO]: { narrator: PREBUILT, prebuiltVoices: [PREBUILT], times: { [PREBUILT]: times } } },
          mixFolder: "aula-mix/",
        },
        comment: true,
      };
      response.writeHead(200, mediaHeaders(path));
      response.end(JSON.stringify(host));
      return true;
    }
    if (path.startsWith("/aula-mix/")) {
      const name = path.slice("/aula-mix/".length);
      const file = join(HOSTED_MIX, name);
      if (name === times) {
        response.writeHead(200, mediaHeaders(path));
        response.end(readFileSync(file));
        return true;
      }
      // The player asks for a sound in parts.
      const part = heard == null || !existsSync(file) ? null : partOf(request, file);
      if (heard == null || part == null) {
        response.writeHead(404, mediaHeaders(path));
        response.end();
        return true;
      }
      response.writeHead(206, { ...mediaHeaders(path), ...part.headers });
      if (heard.head > 0) response.write(part.bytes.subarray(0, heard.head));
      void heard.rest({ file: name, first: part.first, last: part.last }).then(() => {
        response.end(part.bytes.subarray(heard.head));
      });
      return true;
    }
    const file = join(HOSTED_SITE, path.endsWith("/") ? `${path}index.html` : path);
    if (!has(path) || !existsSync(file)) {
      response.writeHead(404, mediaHeaders(path));
      response.end();
      return true;
    }
    response.writeHead(200, mediaHeaders(file));
    response.end(
      path.endsWith("/")
        ? readFileSync(file, "utf8")
            .replace(/<script data-aula-host="static">.*?<\/script>/s, "")
            .replace(
              /"host":\{"kind":"static"[^}]*\}/,
              `"host":{"kind":"cloud","data":"aula-host.json","video":${JSON.stringify(path.split("/")[1])}}`,
            )
        : readFileSync(file),
    );
    return true;
  });
};

/** The answer of the server of the web app: the Inertia page of `path`, and what the server is. */
interface App {
  /** The version of the web app on the server now. */
  version: string;
  /** The URL (path and query) of each Inertia visit. */
  visits: string[];
}

/** The page of a path, for the query and the body of its request. An action answers with the page of another
 * `url`. */
interface Shown {
  component: string;
  props: (query: URLSearchParams, body: unknown) => object;
  url?: string | null | undefined;
}

/** The server of the web app, with `props` as the page of each path. */
async function appServer(app: App, pages: Record<string, Shown>, has: Has) {
  const manifest: Record<string, { file: string; isEntry?: boolean | null | undefined }> = JSON.parse(
    readFileSync(join(CLIENT, "dist/app/.vite/manifest.json"), "utf8"),
  );
  const script = Object.values(manifest).find((one) => one.isEntry === true)?.file ?? "";
  // With no style, the backdrop of a dialog is over the dialog.
  const style = readdirSync(join(CLIENT, "dist/app")).find((file) => file.endsWith(".css")) ?? "";
  const answer = (path: string, response: ServerResponse, request: IncomingMessage): boolean => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? ""}`);
    if (path.startsWith("/api/artifacts")) {
      void storyHttp(url).then(async (got) => {
        response.writeHead(got.status, { "Content-Type": got.headers.get("content-type") ?? "text/plain" });
        response.end(Buffer.from(await got.arrayBuffer()));
      });
      return true;
    }
    if (path.startsWith("/app/")) {
      sendFile(response, join(CLIENT, has(path) ? `dist${path}` : "none"), plainHeaders);
      return true;
    }
    const html = (content: string): true => {
      response.writeHead(200, plainHeaders("index.html"));
      response.end(`<!doctype html><html>${content}</html>`);
      return true;
    };
    // A page that is no player and sends the message of one.
    if (path === "/other")
      return html(
        `<script>parent.postMessage(${JSON.stringify(FILE_MISSING)}, "*"); parent.postMessage("sent", "*")</script>`,
      );
    const shown = pages[path];
    if (shown == null) return false;
    void readText(request).then((sent) => {
      const body: unknown = sent === "" ? null : JSON.parse(sent);
      const props: Record<string, unknown> = { errors: {}, ...shown.props(url.searchParams, body) };
      const page = {
        component: shown.component,
        props,
        url: shown.url ?? url.pathname + url.search,
        version: app.version,
      };
      const visit = request.headers["x-inertia-version"];
      if (visit == null) {
        const data = JSON.stringify(page).replaceAll("<", "\\u003c");
        html(`<head><script>${MODE_SCRIPT}</script><link rel="stylesheet" href="/app/${style}"><script type="module" src="/app/${script}"></script></head>
<body><script data-page="app" type="application/json">${data}</script><div id="app"></div></body>`);
        return;
      }
      app.visits.push(url.pathname + url.search);
      if (visit !== app.version) {
        response.writeHead(409, { "X-Inertia-Location": url.href });
        response.end();
        return;
      }
      // A partial reload gets only the props that it asks for, and the errors.
      const only = request.headers["x-inertia-partial-data"]?.toString().split(",");
      if (only != null)
        page.props = Object.fromEntries(
          Object.entries(props).filter(([name]) => name === "errors" || only.includes(name)),
        );
      response.writeHead(200, { "Content-Type": "application/json", "X-Inertia": "true", Vary: "X-Inertia" });
      response.end(JSON.stringify(page));
    });
    return true;
  };
  return siteServer(join(CLIENT, "dist"), answer, plainHeaders);
}

/** The message of a player whose file did not load. */
const FILE_MISSING = { type: "aula-file-missing", file: "a.js" };

/** Counts the loads of the documents of `page` whose URL starts with `url()`. A redirect is one load. */
function countLoads(page: Page, url: () => string): () => number {
  let loads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.redirectedFrom() == null && request.url().startsWith(url()))
      loads += 1;
  });
  return () => loads;
}

for (const deploys of [true, false]) {
  test(`a missing chunk and ${deploys ? "a new" : "the same"} version of the web app`, async ({ page }) => {
    const app: App = { version: "1.0.0", visits: [] };
    let gone = true;
    await using server = await appServer(
      app,
      { [CODE]: { component: "Code", props: () => codeFileWriter } },
      (path) => {
        if (!path.startsWith("/app/assets/") || !gone) return true;
        if (deploys) app.version = "1.0.1";
        return false;
      },
    );
    page.on("request", (request) => {
      if (request.isNavigationRequest() && app.version === "1.0.1") gone = false;
    });
    const loads = countLoads(page, () => server.url);
    await page.goto(new URL(CODE, server.url).href);
    if (deploys) {
      await expect.poll(loads).toBe(2);
      await expect(page.locator(".shiki").first()).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
    } else {
      await expect(page.getByRole("alert")).toContainText("/app/assets/");
      expect(loads()).toBe(1);
    }
    expect(app.visits).toEqual([CODE]);
  });

  test(`a missing file of the player in its frame and ${deploys ? "a new" : "the same"} version of the web app`, async ({
    page,
  }) => {
    const app: App = { version: "1.0.0", visits: [] };
    let appUrl = "";
    await using media = await mediaServer(
      () => appUrl,
      (path) => {
        const gone = path === `/${playerChunk("build-task")}`;
        if (gone && deploys) app.version = "1.0.1";
        return !gone;
      },
      NO_SOUND,
    );
    let grant = 0;
    const props = (): VideoProps => ({
      ...videoTypical,
      frame: `${media.url}${VIDEO}/?grant=${String(grant++)}`,
    });
    await using server = await appServer(app, { [VIDEO_PAGE]: { component: "Video", props } }, () => true);
    appUrl = server.url;
    const loads = countLoads(page, () => server.url);
    const frames = countLoads(page, () => media.url);
    await page.goto(new URL(VIDEO_PAGE, server.url).href);
    // The web app gets the event, and asks its server.
    await expect.poll(() => app.visits).toEqual(deploys ? expect.arrayContaining([VIDEO_PAGE]) : [VIDEO_PAGE]);
    if (deploys) {
      await expect.poll(loads).toBe(2);
    }
    // The file is missing again after the load: the frame shows its error, and nothing loads again.
    await expect(page.frameLocator("iframe").getByRole("alert")).toContainText(
      `${playerChunk("build-task")} did not load`,
    );
    await expect.poll(() => app.visits.length).toBe(deploys ? 2 : 1);
    expect(loads()).toBe(deploys ? 2 : 1);
    expect(frames()).toBe(deploys ? 2 : 1);
    await expect(page.locator("main iframe")).toBeVisible();
  });
}

test("the tabs of a draft and of a version, and those of the code, ask the server for no page", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  const [draft, version] = ["/projects/demo-videos/drafts/a", "/projects/demo-videos/history/1"];
  await using server = await appServer(
    app,
    {
      [draft]: { component: "Branch", props: () => branchChanges },
      [version]: { component: "Version", props: () => versionTypicalWriter },
      [CODE]: { component: "Code", props: () => codeFileWriter },
    },
    () => true,
  );
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  for (const path of [draft, version]) {
    await page.goto(new URL(path, server.url).href);
    await expect(tab("Changes")).toHaveAttribute("aria-selected", "true");
    await tab("Videos").click();
    await expect(page.getByRole("region", { name: "Videos", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toHaveCount(0);
    await tab("Changes").click();
    await expect(page.getByRole("region", { name: "Changes", exact: true })).toBeVisible();
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
  }
  // The code of a file, then the commits, one commit, and the file again.
  await page.goto(new URL(CODE, server.url).href);
  await expect(page.locator(".shiki").first()).toBeVisible();
  await tab("Commits").click();
  const commits = page.getByRole("main").locator("a[href*='/commit/']");
  await commits.first().click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await expect(commits.first()).toBeVisible();
  await tab("Files").click();
  await expect(page.locator(".shiki").first()).toBeVisible();
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(CODE);
  expect(app.visits).toEqual([]);
});

test("Show more adds the next commits below the list, and the URL stays", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  const history = "/projects/demo-videos/commits/main";
  const more = "/actions/commits/show";
  const next = commitsMoreWriter.commits.map((commit) => ({ ...commit, hash: commit.hash.replace(/^./, "0") }));
  await using server = await appServer(
    app,
    {
      [history]: { component: "Commits", props: () => commitsMoreWriter },
      [more]: {
        component: "Commits",
        props: () => ({ ...commitsMoreWriter, commits: [...commitsMoreWriter.commits, ...next], hasMore: false }),
        url: history,
      },
    },
    () => true,
  );
  await page.goto(new URL(history, server.url).href);
  const rows = page.getByRole("list", { name: "Published versions" }).getByRole("listitem");
  await expect(rows).toHaveCount(next.length);
  const asked = page.waitForRequest((request) => request.url().endsWith(more));
  await page.getByRole("button", { name: "Show more", exact: true }).click();
  expect((await asked).postDataJSON()).toEqual({ address: "demo-videos", branch: "main", shown: next.length });
  await expect(rows).toHaveCount(2 * next.length);
  await expect(page.getByRole("button", { name: "Show more", exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(new URL(history, server.url).href);
  expect(app.visits).toEqual([more]);
});

test.describe("in the time zone of Tokyo, 9 hours after UTC", () => {
  test.use({ timezoneId: "Asia/Tokyo" });

  test("Activity has the days and the hours of the person", async ({ page }) => {
    const times = ["22T16:52", "22T15:00", "22T14:59", "21T15:00", "21T14:59", "20T09:06"];
    const props = (): ActivityProps => ({
      bar: versionTypicalWriter.bar,
      activity: {
        items: times.map((time) => ({
          person: "ana@acme.test",
          platform: "web",
          text: "created the project Finance",
          times: 1,
          href: null,
          time: `2026-12-${time}:00.000Z`,
        })),
        total: times.length,
        start: 0,
        size: 10,
        previousCursor: null,
        nextCursor: null,
      },
    });
    const app: App = { version: "1.0.0", visits: [] };
    await using server = await appServer(app, { "/activity": { component: "Activity", props } }, () => true);
    // It is 2:00 on 23 December in Tokyo.
    await page.clock.setFixedTime("2026-12-22T17:00:00Z");
    await page.goto(new URL("/activity", server.url).href);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Today", "Yesterday", "21 Dec", "20 Dec"]);
    const hours = (day: string) => page.getByRole("list", { name: `Activity, ${day}`, exact: true }).getByRole("time");
    await expect(hours("Today")).toHaveText(["01:52", "00:00"]);
    await expect(hours("Yesterday")).toHaveText(["23:59", "00:00"]);
    await expect(hours("21 Dec")).toHaveText(["23:59"]);
    await expect(hours("20 Dec")).toHaveText(["18:06"]);
  });
});

/** Each `data-mode` that the document of `target` has had. */
const modes = (target: Page | Frame): Promise<unknown> => target.evaluate(() => Reflect.get(window, "modes"));

test("the player in its frame has the mode of the web app: from the first paint, at each change, and after a reload", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  const props = (): VideoProps => ({ ...videoTypical, frame: `${media.url}${VIDEO}/` });
  await using server = await appServer(app, { [VIDEO_PAGE]: { component: "Video", props } }, () => true);
  appUrl = server.url;
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { modes: seen });
    new MutationObserver(() => {
      const mode = document.documentElement.dataset["mode"];
      if (mode != null && mode !== seen.at(-1)) seen.push(mode);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ["data-mode"] });
  });
  const root = page.locator("html");
  const player = page.frameLocator("iframe");
  const both = async (mode: string): Promise<void> => {
    await expect(root).toHaveAttribute("data-mode", mode);
    await expect(player.locator("html")).toHaveAttribute("data-mode", mode);
  };
  // This host has no audio of the video: the player starts, and shows that.
  const ready = () => expect(player.getByRole("alert")).toBeVisible();
  const frame = () => page.frames().find((one) => one.url().startsWith(media.url)) ?? page.mainFrame();

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  await ready();
  await both("dark");
  expect(await modes(frame())).toEqual(["dark"]);

  await page.getByRole("button", { name: videoTypical.bar.user ?? "" }).click();
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  await both("light");
  await page.reload();
  await ready();
  await both("light");
  // The computer is dark, and no part was dark for a moment.
  expect([await modes(page), await modes(frame())]).toEqual([["light"], ["light"]]);

  // Automatic follows the computer.
  await page.getByRole("button", { name: videoTypical.bar.user ?? "" }).click();
  await page.getByRole("menuitemradio", { name: "Automatic" }).click();
  await both("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await both("light");

  // The code of a video cannot change the mode: a message counts only from the page of the app.
  await frame().evaluate(() => {
    window.postMessage({ type: "aula-mode", mode: "dark" }, "*");
  });
  expect(await modes(frame())).toEqual(["light", "dark", "light"]);
  await page.emulateMedia({ colorScheme: "dark" });
  await both("dark");
  expect(await modes(frame())).toEqual(["light", "dark", "light", "dark"]);
});

/** The props of a page of a video, whose player is at `media`: each request has a new grant, and the place of the
 * link as the server gives it to the frame. */
function videoProps(media: string, props: VideoProps): (query: URLSearchParams) => VideoProps {
  let grant = 0;
  return (query) => {
    const number = query.get("at")?.split(".")[1];
    const place = number == null ? "" : `&chapterNumber=1&sentence=${number}`;
    return { ...props, frame: `${media}${VIDEO}/?grant=${String(grant++)}${place}` };
  };
}

test("a link to a sentence of a video: each visit loads the player one time, and the address bar has no place", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  const changes = "/projects/demo-videos/drafts/a";
  let sentences = 0;
  const branch: BranchProps = JSON.parse(
    JSON.stringify(branchChanges).replaceAll(
      '"/r/demo-videos/first-video/"',
      () => `"${VIDEO_PAGE}?at=a-quiet-arrival.${String(++sentences)}"`,
    ),
  );
  await using server = await appServer(
    app,
    {
      [changes]: { component: "Branch", props: () => branch },
      [VIDEO_PAGE]: { component: "Video", props: videoProps(media.url, videoTypical) },
    },
    () => true,
  );
  appUrl = server.url;
  const documents = countLoads(page, () => server.url);
  const players = countLoads(page, () => media.url);
  const player = page.frameLocator("main iframe");
  const links = page.locator('main a[href*="?at="]').filter({ hasText: /^\d+:\d\d$/, visible: true });
  /** The player is there, and the URL of its document has the query `place`. */
  const shows = async (place: string): Promise<void> => {
    // This host has no audio of the video: the player starts, and shows that.
    await expect(player.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(new URL(VIDEO_PAGE, server.url).href);
    expect(await player.locator("html").evaluate((html) => new URL(html.ownerDocument.URL).search)).toBe(place);
  };
  const click = async (index: number): Promise<string> => {
    const number = (await links.nth(index).getAttribute("href"))?.split(".").at(-1) ?? "";
    await links.nth(index).click();
    await shows(`?chapterNumber=1&sentence=${number}`);
    return `${VIDEO_PAGE}?at=a-quiet-arrival.${number}`;
  };
  await page.goto(new URL(changes, server.url).href);
  const first = await click(0);
  expect([documents(), players(), app.visits]).toEqual([1, 1, [first]]);
  await page.goBack();
  const second = await click(1);
  expect(second).not.toBe(first);
  expect([documents(), players(), app.visits]).toEqual([1, 2, [first, second]]);
  // Back and forward: the video starts at its start.
  await page.goBack();
  await expect(links.first()).toBeVisible();
  await page.goForward();
  await shows("");
  expect([documents(), players(), app.visits]).toEqual([1, 3, [first, second, VIDEO_PAGE]]);
  await page.reload();
  await shows("");
  expect([documents(), players()]).toEqual([2, 4]);
  // A link in a new tab is a load of the page, and so is the way back to it from another site.
  await page.goto(new URL(`${VIDEO_PAGE}?at=a-quiet-arrival.1`, server.url).href);
  await shows("?chapterNumber=1&sentence=1");
  expect([documents(), players()]).toEqual([3, 5]);
  await page.goto("about:blank");
  await page.goBack();
  await shows("");
  expect([documents(), players()]).toEqual([4, 6]);
  expect(app.visits).toHaveLength(3);
});

test("with a prebuilt voice, each setting of the player uses the sounds that the page has", async ({ page }) => {
  let asked = 0;
  await using media = await mediaServer(
    () => "http://localhost",
    () => true,
    {
      head: 0,
      rest: () => {
        asked += 1;
        return Promise.resolve();
      },
    },
  );
  await page.goto(`${media.url}${VIDEO}/`);
  const main = page.locator("main");
  const done = () => expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await done();
  // One request for each 10 seconds of the first minute, and one more where a chapter ends.
  const before = asked;
  expect(before).toBeGreaterThan(0);
  expect(before).toBeLessThan(12);

  await twiceSpeed(page);
  await pickSetting(page, [/^Captions/], "Large");
  await pickSetting(page, ["Advanced", /^Caption colours/], "Yellow on dark");
  await pickSetting(page, ["Advanced", /^Highlight spoken word/], "Off");
  await done();
  await press(page.getByRole("button", { name: "Play" }).first());
  await expect(main).toHaveAttribute("data-playback", "playing");
  await expect(page.getByRole("alert")).toBeHidden();
  expect(asked).toBe(before);
});

test("the player starts with the first seconds of an answer, and a seek asks for the sound there first", async ({
  page,
}) => {
  const mix: SiteMix = JSON.parse(readFileSync(join(HOSTED_MIX, MIX_FILE), "utf8"));
  const times: VideoTimes = JSON.parse(readFileSync(join(HOSTED_MIX, mix.videos[VIDEO]?.[PREBUILT] ?? ""), "utf8"));
  const asked: Parameters<Heard["rest"]>[0][] = [];
  // Each answer has its first 2.5 seconds, and never ends.
  await using media = await mediaServer(
    () => "http://localhost",
    () => true,
    {
      head: 2.5 * 48_000,
      rest: (part) => {
        asked.push(part);
        return new Promise(() => {});
      },
    },
  );
  await page.goto(`${media.url}${VIDEO}/`);
  const main = page.locator("main");
  await press(page.getByRole("button", { name: "Play" }).first());
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });

  // The middle of the last chapter that is longer than 20 seconds.
  const lengths = times.chapters.map(({ timeline }) => timeline.samples / 24_000);
  const chapter = lengths.findLastIndex((seconds) => seconds > 20);
  expect(chapter).toBeGreaterThan(0);
  const inside = (lengths[chapter] ?? 0) / 2;
  const before = asked.length;
  const start = lengths.slice(0, chapter).reduce((sum, seconds) => sum + seconds, 0);
  await page.getByRole("slider", { name: "Seek" }).fill(String(start + inside));
  await expect.poll(() => asked.length).toBeGreaterThan(before);
  const next = asked[before];
  expect(next?.file).toBe(times.chapters[chapter]?.sound);
  expect(next?.first).toBeLessThanOrEqual(inside * 48_000);
  expect(next?.last).toBeGreaterThan(inside * 48_000);
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  for (const { first, last } of asked) expect(last - first + 1).toBeLessThanOrEqual(480_000);
});

test("a jump to a comment before the narration is there stays at its sentence when the narration comes", async ({
  page,
}) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  // The sounds wait. The player has its times.
  const narration = Promise.withResolvers<undefined>();
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    { head: 0, rest: () => narration.promise },
  );
  // The sentences of the second chapter of the video. The comment is on the last one.
  const chapter = "a-steady-pace";
  const last = { chapter, number: 4 };
  const props: VideoProps = {
    ...videoTypical,
    sentences: Array.from({ length: last.number }, (_, index) => ({
      chapter,
      chapterNumber: 2,
      title: "A steady pace",
      number: index + 1,
      starts: { [PREBUILT]: 60 },
      text: `Sentence ${String(index + 1)} of the chapter.`,
    })),
    comments: [
      {
        id: "a4c81f37-6b1d-4e8a-a3f7-2c90d5e41b86",
        video: VIDEO,
        chapter,
        sentence: "Sentence 4 of the chapter.",
        text: "Say it slowly.",
        person: "ben@example.com",
        platform: "web",
        time: "2026-12-18T09:20:00.000Z",
        place: { ...last, seconds: null },
        fixed: false,
      },
    ],
  };
  await using server = await appServer(
    app,
    { [VIDEO_PAGE]: { component: "Video", props: videoProps(media.url, props) } },
    () => true,
  );
  appUrl = server.url;
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  const player = page.frameLocator("main iframe");
  const main = player.locator("main");
  const seek = player.getByRole("slider", { name: "Seek" });
  const position = () => seek.inputValue().then(Number);
  const length = () => seek.getAttribute("max").then(Number);
  // The title card and the three chapters, on the times of the video.
  await expect(player.locator(".chapters li")).toHaveCount(4);
  // The time is that of the voice that the player sent.
  await page.getByRole("button", { name: "Go to 1:00" }).click();
  await expect.poll(position).toBeGreaterThan(0);
  const before = { position: await position(), length: await length() };
  narration.resolve(undefined);
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "paused");
  // The video has its exact length before its sound loads.
  expect({ position: await position(), length: await length() }).toEqual(before);
  await press(player.getByRole("button", { name: "Comment", exact: true }), player);
  await expect(page.getByRole("dialog", { name: "New comment" })).toContainText("Sentence 4 of the chapter.");
});

/** The answer to a post: the page, with an error for an empty text. */
const answer = (props: (query: URLSearchParams) => VideoProps) => (query: URLSearchParams, body: unknown) => {
  const sent = String(Reflect.get(Object(body), "text"));
  return { ...props(query), ...(sent.trim() === "" ? { errors: { text: "Write a text." } } : {}) };
};

test("no action on the page of a video loads the player again", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  const draft = `/r/demo-videos/@${"a".repeat(40)}/${VIDEO}/`;
  const published = videoProps(media.url, videoTypical);
  const commented = videoProps(media.url, videoComments);
  const ofDraft = videoProps(media.url, videoOfOpenDraft);
  await using server = await appServer(
    app,
    {
      [VIDEO_PAGE]: { component: "Video", props: published },
      [draft]: { component: "Video", props: ofDraft },
      "/actions/comment/write": { component: "Video", props: answer(commented), url: VIDEO_PAGE },
      "/actions/comment/close": { component: "Video", props: answer(published), url: VIDEO_PAGE },
      "/actions/thread/start": { component: "Video", props: answer(ofDraft), url: draft },
    },
    () => true,
  );
  appUrl = server.url;
  const documents = countLoads(page, () => server.url);
  const players = countLoads(page, () => media.url);
  const player = page.frameLocator("main iframe");
  const root = player.locator("html");
  /** Opens the page at `path`, and marks the document of its player. */
  const open = async (path: string): Promise<void> => {
    await page.goto(new URL(path, server.url).href);
    await expect(player.getByRole("alert")).toBeVisible();
    await root.evaluate((html) => {
      html.dataset["mark"] = "the first load";
      window.addEventListener("message", ({ data }) => {
        html.dataset["last"] = JSON.stringify(data);
      });
    });
  };
  /** The document of the player is the marked one, and each of the `loads` pages loaded one time. */
  const same = async (loads: number): Promise<void> => {
    await expect(root).toHaveAttribute("data-mark", "the first load");
    expect([documents(), players()]).toEqual([loads, loads]);
  };
  const says = (message: object) =>
    root.evaluate((_, sent) => {
      parent.postMessage(sent, "*");
    }, message);
  const at = { chapterNumber: videoTypical.sentences[0]?.chapterNumber, number: videoTypical.sentences[0]?.number };
  /** Presses the comment button of the player, and writes in the dialog `name` with the button `action`: first no
   * text. */
  const write = async (name: string, field: string, action: string): Promise<void> => {
    await says({ type: "aula-comment", at });
    const dialog = page.getByRole("dialog", { name });
    await dialog.getByRole("textbox", { name: field }).fill(" ");
    await dialog.getByRole("button", { name: action }).click();
    await expect(dialog).toContainText("Write a text.");
    await dialog.getByRole("textbox", { name: field }).fill("Say it slowly.");
    await dialog.getByRole("button", { name: action }).click();
    await expect(dialog).toHaveCount(0);
  };

  await open(`${VIDEO_PAGE}?at=a-quiet-arrival.1`);
  await write("New comment", "Comment", "Save");
  await same(1);
  const comments = page.getByRole("region", { name: "Comments", exact: true });
  await comments
    .getByRole("button", { name: /^Go to / })
    .first()
    .click();
  await expect(root).toHaveAttribute("data-last", /"aula-go"/);
  await same(1);
  // The times are those of the voice that the player told the page.
  const timed = comments.getByRole("button", { name: /^Go to / }).first();
  expect(timeWith("aula/george")).not.toBe(timeWith("phonon/zoey"));
  await expect(timed).toHaveAccessibleName(`Go to ${timeWith(PREBUILT)}`);
  // The dialog of a new comment is beside the list, and its time changes too.
  const place = { chapterNumber: COMMENTED?.chapterNumber, number: COMMENTED?.number };
  await says({ type: "aula-comment", at: place });
  const writing = page.getByRole("dialog", { name: "New comment" }).getByRole("group", { name: "Sentence" });
  for (const [narrator, text] of [
    ["phonon/zoey", timeWith("phonon/zoey")],
    ["phonon/maeve", "Ch. 2"],
    ["aula/george", timeWith("aula/george")],
  ] as const) {
    await says({ type: "aula-narrator", narrator });
    await expect(timed).toHaveAccessibleName(`Go to ${text}`);
    await expect(writing.getByText(text, { exact: true })).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(writing).toHaveCount(0);
  await same(1);
  await comments.getByRole("button", { name: "Close", exact: true }).first().click();
  const closing = page.getByRole("dialog", { name: "Close this comment" });
  await closing.getByRole("textbox").fill(" ");
  await closing.getByRole("button", { name: "Close comment" }).click();
  await expect(closing).toContainText("Write a text.");
  await closing.getByRole("textbox").fill("The next chapter says it.");
  await closing.getByRole("button", { name: "Close comment" }).click();
  await expect(closing).toHaveCount(0);
  await expect(comments).toContainText("No open comment");
  await same(1);

  // The profile menu stays open after a choice of the mode.
  await page.getByRole("button", { name: videoTypical.bar.user ?? "" }).click();
  for (const [name, mode] of [
    ["Dark", "dark"],
    ["Light", "light"],
  ] as const) {
    await page.getByRole("menuitemradio", { name }).click();
    await expect(root).toHaveAttribute("data-mode", mode);
  }
  await page.getByRole("menuitem", { name: "About" }).click();
  await expect(page.getByRole("dialog", { name: "About" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "About" })).toHaveCount(0);
  await same(1);

  // The question about a new version, when there is none.
  const visits = app.visits.length;
  await says(FILE_MISSING);
  await expect.poll(() => app.visits.length).toBe(visits + 1);
  await same(1);
  await expect(page).toHaveURL(new URL(VIDEO_PAGE, server.url).href);

  await open(draft);
  await write("New thread", "Message", "Start thread");
  await same(2);
});

test("the web app ignores the message of a player from another window and from another origin", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
    NO_SOUND,
  );
  const props = (): VideoProps => ({ ...videoTypical, frame: `${media.url}${VIDEO}/` });
  await using server = await appServer(app, { [VIDEO_PAGE]: { component: "Video", props } }, () => true);
  appUrl = server.url;
  await page.addInitScript(() => {
    window.addEventListener("message", (event) => {
      if (event.data === "sent") document.documentElement.dataset["sent"] = event.origin;
    });
  });
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  await expect(page.locator("main iframe")).toBeVisible();
  const root = page.locator("html");
  // Another window, on the origin of the web app.
  await page.evaluate(() => {
    const other = document.createElement("iframe");
    other.src = "/other";
    document.body.append(other);
  });
  await expect(root).toHaveAttribute("data-sent", new URL(server.url).origin);
  // The window of the player, on another origin than the media origin.
  await page.evaluate(() => {
    delete document.documentElement.dataset["sent"];
    const frame = document.querySelector<HTMLIFrameElement>("main iframe");
    if (frame?.contentWindow != null) frame.contentWindow.location.href = "/other";
  });
  await expect(root).toHaveAttribute("data-sent", new URL(server.url).origin);
  expect(app.visits).toEqual([]);
});

/** A chat with the card of one video: `watch` answers each call of the tool. The card is in a frame,
 * and the host answers its JSON-RPC. */
async function openChat(page: Page, url: string, watch: () => unknown) {
  let watches = 0;
  // The card of a public chat reads a public media origin; here both are on loopback.
  await page.context().grantPermissions(["local-network-access"]);
  await page.exposeFunction("watch", () => {
    watches += 1;
    return watch();
  });
  await page.route("**/chat", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script>
addEventListener("message", async (event) => {
  const card = document.querySelector("iframe").contentWindow;
  if (event.source !== card) return;
  const { id, method } = event.data;
  const answer = (result) => card.postMessage({ jsonrpc: "2.0", id, result }, "*");
  if (method === "ui/initialize") {
    answer({});
    card.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { structuredContent: { cards: [${JSON.stringify(publishedCard)}] } } }, "*");
  }
  if (method === "tools/call") answer({ structuredContent: await window.watch() });
  // The chat answers only when the test calls this function. The card has the answer when its scheme is light.
  if (method === "ui/message") document.takeMessage = () => {
    answer({});
    card.postMessage({ jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { theme: "light" } }, "*");
  };
});
</script><iframe src="/card" style="width:800px;height:700px"></iframe>`,
    }),
  );
  const html = readFileSync(join(CLIENT, "dist/card.html"), "utf8");
  await page.route("**/card", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(`${url}chat`);
  const card = page.frameLocator("iframe");
  await card.getByRole("button", { name: "Play" }).click();
  return { card, watches: () => watches };
}

/** What `watch` answers for the video of the site at `media`. */
const watched = (media: string): Watched => {
  const lite = readdirSync(join(HOSTED_SITE, "aula-npm")).find((file) => /^lite-.*\.html$/.test(file)) ?? "";
  return {
    state: "ready",
    player: `${media}aula-npm/${lite}`,
    start: { site: media, video: VIDEO, page: `${VIDEO}/`, comment: false },
    sentences: [],
  };
};

for (const again of [false, true]) {
  test(`the card: a missing file makes the player again, ${again ? "and a second one shows the error" : "one time"}`, async ({
    page,
  }) => {
    let asked = 0;
    await using media = await mediaServer(
      () => "http://127.0.0.1/",
      (path) => path !== `/${playerChunk("build-task")}` || (++asked > 1 && !again),
      NO_SOUND,
    );
    const { card, watches } = await openChat(page, media.url, () => watched(media.url));
    await expect.poll(watches).toBe(2);
    await expect.poll(() => asked).toBe(2);
    if (again) {
      await expect(card.getByText("A file of the video did not load. Press Full player.")).toBeVisible();
      await expect(card.locator("iframe")).toHaveCount(0);
    } else {
      await expect(card.locator("iframe")).toHaveCount(1);
      await expect(card.getByText("A file of the video did not load.")).toHaveCount(0);
    }
    await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
    expect(watches()).toBe(2);
  });
}

test("the card: a video plays its final sounds, and its player asks for no G2P, no voice and no stem", async ({
  page,
}) => {
  const asked: string[] = [];
  let sounds = 0;
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    (path) => {
      asked.push(path);
      return true;
    },
    {
      head: 0,
      rest: () => {
        sounds += 1;
        return Promise.resolve();
      },
    },
  );
  const { card } = await openChat(page, media.url, () => watched(media.url));
  const player = card.frameLocator("iframe");
  const main = player.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await press(main.locator(".play"), player);
  await expect(main.locator(".caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
  expect(sounds).toBeGreaterThan(0);
  expect(asked.some((path) => /\/script-[0-9a-f]+\.json$/.test(path))).toBe(true);
  expect(asked.filter(isG2pFile)).toEqual([]);
  // The voices and the stems are hosted files.
  expect(asked.filter((path) => path.startsWith("/aula-cdn/") || path.startsWith("/aula-speech/"))).toEqual([]);
});

test("the full player plays the final sounds with no isolation headers, and asks for no voice file, no G2P and no stem", async ({
  page,
}) => {
  const asked: string[] = [];
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    (path) => {
      asked.push(path);
      return true;
    },
    { head: 0, rest: () => Promise.resolve() },
  );
  await using server = await appServer(
    { version: "1.0.0", visits: [] },
    { [VIDEO_PAGE]: { component: "Video", props: videoProps(media.url, videoTypical) } },
    () => true,
  );
  appUrl = server.url;
  await page.goto(new URL(VIDEO_PAGE, server.url).href);
  const player = page.frameLocator("iframe");
  const main = player.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await press(main.locator(".play"), player);
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(player.getByRole("alert")).toBeHidden();
  expect(await player.locator("html").evaluate(() => crossOriginIsolated)).toBe(false);
  const { voices }: { voices: string[] } = JSON.parse(
    readFileSync(join(CLIENT, "../aula-cli/web/site/.player.json"), "utf8"),
  );
  expect(asked.filter((path) => voices.includes(path.slice(1)))).toEqual([]);
  expect(asked.filter((path) => path.startsWith("/aula-cdn/") || path.startsWith("/aula-speech/"))).toEqual([]);
});

test("the card: another window cannot ask for the player, and a player cannot speak for the host", async ({ page }) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    NO_SOUND,
  );
  const { card, watches } = await openChat(page, media.url, () => watched(media.url));
  await expect(card.locator("iframe")).toHaveCount(1);
  await card.locator("html").evaluate((html, message) => {
    window.addEventListener("message", (event) => {
      if (event.data === "sent") html.dataset["sent"] = "true";
    });
    const other = document.createElement("iframe");
    other.id = "other";
    other.srcdoc = `<script>parent.postMessage(${JSON.stringify(message)}, "*"); parent.postMessage("sent", "*")</script>`;
    document.body.append(other);
  }, FILE_MISSING);
  await expect(card.locator("html")).toHaveAttribute("data-sent", "true");
  expect(watches()).toBe(1);
  await card.locator("html").evaluate((html) => {
    delete html.dataset["sent"];
  });
  await card
    .frameLocator("article iframe")
    .locator("html")
    .evaluate(() => {
      const params = { isError: true, content: [{ type: "text", text: "not the host" }] };
      parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params }, "*");
      parent.postMessage("sent", "*");
    });
  await expect(card.locator("html")).toHaveAttribute("data-sent", "true");
  await expect(card.getByText("not the host")).toHaveCount(0);
  await expect(card.locator("article iframe")).toHaveCount(1);
});

/** The sentence of the video in the card. */
const LATE: VideoSentence = {
  chapter: "one",
  chapterNumber: 1,
  title: "One",
  number: 1,
  starts: { "aula/george": 3 },
  text: "It is late.",
};

test("the card: Cancel works while the chat does not answer, and a late answer does nothing to a new text", async ({
  page,
}) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    NO_SOUND,
  );
  const { card } = await openChat(page, media.url, () => ({ ...watched(media.url), sentences: [LATE] }));
  const text = card.getByRole("textbox", { name: "Comment" });
  const comment = async () => {
    await card
      .frameLocator("article iframe")
      .locator("html")
      .evaluate(() => {
        parent.postMessage({ type: "aula-narrator", narrator: "aula/george" }, "*");
        parent.postMessage({ type: "aula-comment", at: { chapterNumber: 1, number: 1 } }, "*");
      });
    await expect(card.getByRole("button", { name: "0:03, show the sentence" })).toBeVisible();
  };
  await comment();
  await text.fill("The first text.");
  await card.getByRole("button", { name: "Send to the chat" }).click();
  await expect(card.getByRole("button", { name: "Send to the chat" })).toBeDisabled();
  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
  await expect(text).toHaveCount(0);

  await comment();
  await text.fill("The second text.");
  await page.evaluate(() => {
    const take: unknown = Reflect.get(document, "takeMessage");
    if (typeof take === "function") take();
  });
  await expect(card.locator("html")).toHaveCSS("color-scheme", "light");
  await expect(text).toHaveValue("The second text.");
  await expect(card.getByRole("button", { name: "Send to the chat" })).toBeEnabled();
});

test("the card: the text box is as high as the row, shows the sentence on a press, and says that the chat has the comment", async ({
  page,
}) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    NO_SOUND,
  );
  const { card } = await openChat(page, media.url, () => ({ ...watched(media.url), sentences: [LATE] }));
  await expect(card.locator("article iframe")).toHaveCount(1);
  const height = () => card.getByRole("article").evaluate((article) => article.getBoundingClientRect().height);
  const closed = await height();
  await card
    .frameLocator("article iframe")
    .locator("html")
    .evaluate(() => {
      parent.postMessage({ type: "aula-narrator", narrator: "aula/george" }, "*");
      parent.postMessage({ type: "aula-comment", at: { chapterNumber: 1, number: 1 } }, "*");
    });
  const text = card.getByRole("textbox", { name: "Comment" });
  await expect(text).toBeFocused();
  expect(await height()).toBe(closed);
  await expect(card.getByText("“It is late.”")).toBeHidden();
  await card.getByRole("button", { name: "0:03, show the sentence" }).click();
  await expect(card.getByText("“It is late.”")).toBeVisible();

  await text.fill("Say it sooner.");
  await card.getByRole("button", { name: "Send to the chat" }).click();
  await expect(text).toHaveJSProperty("readOnly", true);
  await expect.poll(() => page.evaluate(() => typeof Reflect.get(document, "takeMessage"))).toBe("function");
  await page.evaluate(() => {
    const take: unknown = Reflect.get(document, "takeMessage");
    if (typeof take === "function") take();
  });
  await expect(card.getByRole("status")).toHaveText("Sent to the chat");
  await expect(card.locator("article iframe")).toBeFocused();
  expect(await height()).toBe(closed);
  // The title comes back.
  await expect(card.getByRole("heading")).toBeVisible();
  await expect(card.getByText("Sent to the chat")).toHaveCount(0);
});

test("the card: an answer of watch that it cannot read shows an error and the link", async ({ page }) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
    NO_SOUND,
  );
  const { card, watches } = await openChat(page, media.url, () => ({ state: "ready", video: "a new shape" }));
  await expect(card.getByText("This card cannot read the answer of aula-cloud. Press Full player.")).toBeVisible();
  await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
  expect(watches()).toBe(1);
});
