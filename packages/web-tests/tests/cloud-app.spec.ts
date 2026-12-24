import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { expect, type Frame, type Page, test } from "@playwright/test";

import type { HostData } from "aula-engine/contract";

import type {
  BranchProps,
  Card,
  CodeProps,
  CommitsProps,
  VersionProps,
  VideoProps,
  Watched,
} from "../../aula-cloud-client/src/generated/contract.ts";
import { MODE_SCRIPT } from "../../aula-cloud-client/src/appearance.ts";
import { playerChunk } from "../site-names.ts";
import { fileHeaders, sendFile, siteServer } from "../site-server.ts";
import { PAGES_SITE } from "../sites.ts";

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
  videoTypical,
}: {
  branchChanges: BranchProps;
  codeFileWriter: CodeProps;
  commitsMoreWriter: CommitsProps;
  storyHttp: (input: URL) => Promise<Response>;
  versionTypicalWriter: VersionProps;
  videoTypical: VideoProps;
} = await import(FIXTURES);
const { card: publishedCard }: { card: Card } = await import(
  new URL("../../aula-storybook/src/happy-path/cards.ts", import.meta.url).href
);

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await promisify(execFile)("pnpm", ["--dir", CLIENT, "build"]);
});

/** Whether the server has the file at `path` now. */
type Has = (path: string) => boolean;

/** The headers of a file of the media origin: the card reads it from an opaque origin, and the web
 * app shows a page in a frame. */
const mediaHeaders = (file: string) => ({
  ...fileHeaders(file),
  "Access-Control-Allow-Origin": "*",
  "Cross-Origin-Resource-Policy": "cross-origin",
});

/** The media origin: the site of `PAGES_SITE` as aula-cloud serves it to the web app at `app`. */
const mediaServer = (app: () => string, has: Has) =>
  siteServer(PAGES_SITE, (path, response) => {
    if (path === "/aula-host.json") {
      const voice = "phonon/zoey";
      const host: HostData = {
        contract: 2,
        app: new URL(app()).origin,
        cdn: "/aula-cdn/",
        narration: {
          videos: { [VIDEO]: { narrator: voice, preNarrators: [voice] } },
          cueFolder: "aula-cue/",
        },
      };
      response.writeHead(200, mediaHeaders(path));
      response.end(JSON.stringify(host));
      return true;
    }
    const file = join(PAGES_SITE, path.endsWith("/") ? `${path}index.html` : path);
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

/** The answer of the server of the web app: the Inertia page of `path`, and what the server is. */
interface App {
  /** The version of the web app on the server now. */
  version: string;
  /** The URL (path and query) of each Inertia visit. */
  visits: string[];
}

/** The page of a path. An action answers with the page of another `url`. */
interface Shown {
  component: string;
  props: () => object;
  url?: string | null | undefined;
}

/** The server of the web app, with `props` as the page of each path. */
async function appServer(app: App, pages: Record<string, Shown>, has: Has) {
  const manifest: Record<string, { file: string; isEntry?: boolean | null | undefined }> = JSON.parse(
    readFileSync(join(CLIENT, "dist/app/.vite/manifest.json"), "utf8"),
  );
  const script = Object.values(manifest).find((one) => one.isEntry === true)?.file ?? "";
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
      sendFile(response, join(CLIENT, has(path) ? `dist${path}` : "none"));
      return true;
    }
    const html = (text: string): true => {
      response.writeHead(200, fileHeaders("index.html"));
      response.end(`<!doctype html><html>${text}</html>`);
      return true;
    };
    // A page that is no player and sends the message of one.
    if (path === "/other")
      return html(
        `<script>parent.postMessage(${JSON.stringify(FILE_MISSING)}, "*"); parent.postMessage("sent", "*")</script>`,
      );
    const shown = pages[path];
    if (shown == null) return false;
    const page = JSON.stringify({
      component: shown.component,
      props: { errors: {}, ...shown.props() },
      url: shown.url ?? url.pathname + url.search,
      version: app.version,
    });
    const visit = request.headers["x-inertia-version"];
    if (visit == null) {
      return html(`<head><script>${MODE_SCRIPT}</script><script type="module" src="/app/${script}"></script></head>
<body><script data-page="app" type="application/json">${page.replaceAll("<", "\\u003c")}</script><div id="app"></div></body>`);
    }
    app.visits.push(url.pathname + url.search);
    if (visit !== app.version) {
      response.writeHead(409, { "X-Inertia-Location": url.href });
      response.end();
      return true;
    }
    response.writeHead(200, { "Content-Type": "application/json", "X-Inertia": "true", Vary: "X-Inertia" });
    // The partial reload of the question asks for no props but the errors.
    const only = request.headers["x-inertia-partial-data"] === "errors";
    response.end(only ? JSON.stringify({ ...JSON.parse(page), props: { errors: {} } }) : page);
    return true;
  };
  return siteServer(join(CLIENT, "dist"), answer);
}

/** The message of a player whose file did not load. */
const FILE_MISSING = { contract: 2, type: "aula-file-missing", file: "a.js" };

/** Counts the loads of the documents of `page` whose URL starts with `url()`. */
function countLoads(page: Page, url: () => string): () => number {
  let loads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.url().startsWith(url())) loads += 1;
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
    window.postMessage({ contract: 2, type: "aula-mode", mode: "dark" }, "*");
  });
  expect(await modes(frame())).toEqual(["light", "dark", "light"]);
  await page.emulateMedia({ colorScheme: "dark" });
  await both("dark");
  expect(await modes(frame())).toEqual(["light", "dark", "light", "dark"]);
});

test("the web app ignores the message of a player from another window and from another origin", async ({ page }) => {
  const app: App = { version: "1.0.0", visits: [] };
  let appUrl = "";
  await using media = await mediaServer(
    () => appUrl,
    () => true,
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
  const lite = readdirSync(join(PAGES_SITE, "aula-npm")).find((file) => /^lite-.*\.html$/.test(file)) ?? "";
  return {
    state: "ready",
    player: `${media}aula-npm/${lite}`,
    start: { contract: 2, site: media, video: VIDEO, page: `${VIDEO}/`, comment: false },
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

test("the card: another window cannot ask for the player, and a player cannot speak for the host", async ({ page }) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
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

test("the card: Cancel works while the chat does not answer, and a late answer does nothing to a new text", async ({
  page,
}) => {
  await using media = await mediaServer(
    () => "http://127.0.0.1/",
    () => true,
  );
  const sentence = { chapter: "one", chapterNumber: 1, title: "One", number: 1, seconds: 3, text: "It is late." };
  const { card } = await openChat(page, media.url, () => ({ ...watched(media.url), sentences: [sentence] }));
  const text = card.getByRole("textbox", { name: "Comment" });
  const comment = async () => {
    await card
      .frameLocator("article iframe")
      .locator("html")
      .evaluate(() => {
        parent.postMessage({ contract: 2, type: "aula-comment", at: { chapter: 1, number: 1 } }, "*");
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
  );
  const sentence = { chapter: "one", chapterNumber: 1, title: "One", number: 1, seconds: 3, text: "It is late." };
  const { card } = await openChat(page, media.url, () => ({ ...watched(media.url), sentences: [sentence] }));
  await expect(card.locator("article iframe")).toHaveCount(1);
  const height = () => card.getByRole("article").evaluate((article) => article.getBoundingClientRect().height);
  const closed = await height();
  await card
    .frameLocator("article iframe")
    .locator("html")
    .evaluate(() => {
      parent.postMessage({ contract: 2, type: "aula-comment", at: { chapter: 1, number: 1 } }, "*");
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
  );
  const { card, watches } = await openChat(page, media.url, () => ({ state: "ready", video: "a new shape" }));
  await expect(card.getByText("This card cannot read the answer of aula-cloud. Press Full player.")).toBeVisible();
  await expect(card.getByRole("link", { name: "Full player" })).toBeVisible();
  expect(watches()).toBe(1);
});
