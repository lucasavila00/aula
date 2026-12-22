import type { Frame, Page, Request } from "@playwright/test";

import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

import { openPlaylist, playlistItems, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { isSiteWeights, SITE_WEIGHTS } from "../hosts.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fileHeaders, siteServer } from "../site-server.ts";
import { fixtureManifest } from "../site-names.ts";
import { FIXTURES_SITE, ISOLATION_SITE } from "../sites.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// Cross-origin isolation (#933) on the site of the fixtures, served with no isolation headers, as
// GitHub Pages does (ISOLATION_SITE, playwright.config.ts): the other preview servers send the
// headers, as `aula dev` does. The page registers the service worker `isolation-<hash>.js`, which adds
// the headers, and loads again one time. When the page cannot be isolated, it shows the error
// screen and plays nothing (#1315): there is no fallback voice. A fake narrator speaks silence at
// once (fast-narrator.ts). The weight
// file and the stems come from the site's copy (`aula build --copy-cdn`, build-sites.ts).
//
// The other tests block service workers (playwright.config.ts): this file allows them.

test.use({ serviceWorkers: "allow" });

const SPEAK_MS = 50;

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
});

/** The loads of the documents of `page`: each navigation request of a frame that `count` accepts. */
function loads(page: Page, count: (request: Request) => boolean): { count: number } {
  const seen = { count: 0 };
  page.on("request", (request) => {
    if (request.resourceType() === "document" && count(request)) seen.count += 1;
  });
  return seen;
}

/** The requests of `page` for the weight file of aula-voice. */
function weightRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (isSiteWeights(request.url())) seen.push(request.url());
  });
  return seen;
}

/** The key of `sessionStorage` where the init script of `weightFetches` counts. */
const FETCHES = "aula-test-weight-fetches";

/** Counts the calls of `fetch` for the weight file in each load of `page`, and gives the count.
 * The page asks the network for the file only with `fetch` (early.ts of aula-player). A
 * test with the isolation worker cannot count the requests with `page.on("request")`: in WebKit,
 * once the worker controls the page, Playwright sometimes gives no request event for the file, also
 * when the page fetches it (#973). `sessionStorage` keeps the count over the second load, in the
 * same tab. */
async function weightFetches(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(
    ({ path, key }) => {
      const original = window.fetch.bind(window);
      window.fetch = (input: RequestInfo | URL, init?: RequestInit | null | undefined): Promise<Response> => {
        const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
        if (new URL(raw, document.baseURI).pathname.endsWith(`/${path}`)) {
          sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key) ?? "0") + 1));
        }
        return original(input, init == null ? undefined : init);
      };
    },
    { path: SITE_WEIGHTS, key: FETCHES },
  );
  return () => page.evaluate((key) => Number(sessionStorage.getItem(key) ?? "0"), FETCHES);
}

/** Plays the video that `frame` shows, and waits until it plays. */
async function plays(frame: Page | Frame): Promise<void> {
  const main = frame.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 120_000 });
  await frame.locator("main .play").click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(frame.getByRole("alert")).toBeHidden();
}

const isolated = (frame: Page | Frame): Promise<boolean> => frame.evaluate(() => crossOriginIsolated);

/** The error screen of a page that is not cross-origin isolated (#1315): its cause, a Reload
 * button, and no player. */
async function isolationError(frame: Page | Frame): Promise<void> {
  const screen = frame.getByRole("alert");
  await screen.waitFor();
  await expect(screen).toContainText("This page is not cross-origin isolated, so the voices cannot run.");
  await expect(frame.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(frame.locator("main")).toBeHidden();
}

test("on a host with no isolation headers, the page is isolated after one load again, downloads the weight file one time, and plays", async ({
  page,
}) => {
  const documents = loads(page, () => true);
  const weights = await weightFetches(page);
  await page.goto(`${ISOLATION_SITE}first-video/`);
  await waitForPage(page, () => crossOriginIsolated, undefined, { timeout: 30_000 });
  // The list shows on the isolated page (this check was in shared.spec.ts for the static site).
  await openPlaylist(page);
  await expect(playlistItems(page).first()).toBeVisible({ timeout: 60_000 });
  await page.goBack();
  await plays(page);
  expect(documents.count).toBe(2);
  expect(await weights()).toBe(1);
  expect(await page.evaluate(() => navigator.serviceWorker.controller != null)).toBe(true);
});

/** The key of `sessionStorage` where the init script of `crashScreens` writes the message of each
 * error screen. */
const CRASHES = "aula-test-crash-screens";

/** Writes the message of each error screen of `page` in `sessionStorage`, which keeps it over the
 * load again, and gives the messages. The error screen of a page that loads again shows only until
 * the new page comes. */
async function crashScreens(page: Page): Promise<() => Promise<string | null | undefined>> {
  await page.addInitScript((key) => {
    new MutationObserver(() => {
      const screen = document.querySelector<HTMLElement>(".crash:not([data-test-seen])");
      if (screen == null) return;
      screen.dataset["testSeen"] = "";
      const message = screen.querySelector(".message")?.textContent ?? "";
      sessionStorage.setItem(key, `${sessionStorage.getItem(key) ?? ""}${message}\n`);
    }).observe(document, { childList: true, subtree: true });
  }, CRASHES);
  return () => page.evaluate((key) => sessionStorage.getItem(key), CRASHES);
}

test("the load again of the first visit shows no error screen, also when it stops a fetch of the app (#1149)", async ({
  page,
}) => {
  const crashes = await crashScreens(page);
  // On the first load, the reload of the worker waits until the app fetches the site list, and then
  // comes at once after the fetch starts: the reload stops it. Firefox and WebKit fail the fetch
  // at once, while the page still shows, and the app gets the error.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("/aula-isolation-reload") != null) return;
    let reload: (() => void) | undefined | null;
    const change = Promise.withResolvers<void>();
    const container = navigator.serviceWorker;
    const add = container.addEventListener.bind(container);
    container.addEventListener = (
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions | null | undefined,
    ): void => {
      if (type !== "controllerchange" || typeof listener !== "function") {
        add(type, listener, options == null ? undefined : options);
        return;
      }
      reload = () => {
        listener.call(container, new Event(type));
      };
      add(
        type,
        () => {
          change.resolve();
        },
        options == null ? undefined : options,
      );
    };
    const original = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit | null | undefined): Promise<Response> => {
      const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
      if (!/\/site-[0-9a-f]+\.json$/.test(url)) return original(input, init == null ? undefined : init);
      return change.promise.then(() => {
        const answer = original(input, init == null ? undefined : init);
        if (reload == null) throw new Error("the page has no listener of controllerchange");
        reload();
        return answer;
      });
    };
  });
  const documents = loads(page, () => true);
  await page.goto(`${ISOLATION_SITE}first-video/`);
  await waitForPage(page, () => crossOriginIsolated, undefined, { timeout: 30_000 });
  await openPlaylist(page);
  await expect(playlistItems(page).first()).toBeVisible({ timeout: 60_000 });
  expect(documents.count).toBe(2);
  expect(await crashes()).toBeNull();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("with service workers blocked, the page is not isolated: it shows the error screen, loads one time, downloads no weight file and plays nothing; its Reload loads it again one time, still with the error, and never more (#1315)", async ({
  browser,
}) => {
  await using context = await browser.newContext({ serviceWorkers: "block", baseURL: ISOLATION_SITE });
  const page = await context.newPage();
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
  const documents = loads(page, () => true);
  const weights = weightRequests(page);
  await page.goto(`${ISOLATION_SITE}first-video/`);
  await isolationError(page);
  expect(await isolated(page)).toBe(false);
  expect(documents.count).toBe(1);
  expect(weights).toEqual([]);
  await page.getByRole("button", { name: "Reload" }).click();
  await isolationError(page);
  expect(documents.count).toBe(2);
});

test("in a frame of a page of another origin, the page is not isolated: it shows the error screen, loads one time and plays nothing", async ({
  page,
}) => {
  const site = new URL("first-video/", ISOLATION_SITE);
  // The parent page comes from a server of the test, on another port: another origin. It is a real
  // local server, not `page.route`: Chromium blocks a frame of a local address in a page that does
  // not come from a local address.
  await using server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(
      `<!DOCTYPE html><iframe src="${site.href}" allow="autoplay" style="width:1200px;height:700px"></iframe>`,
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address == null || typeof address === "string") throw new Error("the server of the parent page has no port");
  const parent = `http://127.0.0.1:${String(address.port)}/`;
  const documents = loads(page, (request) => request.url().startsWith(site.origin));
  await page.goto(parent);
  const inner = page.frames().find((candidate) => candidate.url().startsWith(site.origin));
  if (inner == null) throw new Error("the page has no frame of the site");
  await isolationError(inner);
  expect(await isolated(inner)).toBe(false);
  expect(documents.count).toBe(1);
});

test("after a hard reload, which skips the service worker, the page is not isolated: it shows the error screen and does not load again", async ({
  page,
}) => {
  await page.goto(`${ISOLATION_SITE}first-video/`);
  await waitForPage(page, () => crossOriginIsolated, undefined, { timeout: 30_000 });
  const documents = loads(page, () => true);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.reload", { ignoreCache: true });
  await page.waitForLoadState("load");
  await isolationError(page);
  expect(await isolated(page)).toBe(false);
  expect(documents.count).toBe(1);
});

/** The files of the active and of the waiting worker of each registration that `opened` sees. */
const workers = (opened: Page): Promise<unknown> =>
  opened.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).map(({ active, waiting }) =>
      [active, waiting].map((one) => (one == null ? null : new URL(one.scriptURL).pathname)),
    ),
  );

test("a visitor with the service worker of an earlier build keeps it while the page is open, and has only the new worker at the next visit", async ({
  page,
  context,
}) => {
  const html = await readFile(join(FIXTURES_SITE, "index.html"), "utf8");
  const worker = /"(isolation-[0-9a-f]{8}\.js)"/.exec(html)?.[1];
  if (worker == null) throw new Error("the page names no service worker");
  const script = await readFile(join(FIXTURES_SITE, worker));
  // The host sends no isolation headers. Its first deploy has the worker at another name and a page
  // that registers it. The second deploy is the site: the old worker is not there.
  let deployed = false;
  await using host = await siteServer(FIXTURES_SITE, (path, response) => {
    const send = (type: string, body: Uint8Array | string): boolean => {
      response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
      response.end(body);
      return true;
    };
    if (!deployed && path === "/isolation.js") return send("text/javascript", script);
    if (!deployed) return send("text/html", "<!DOCTYPE html><title>the first deploy</title>");
    const file = join(FIXTURES_SITE, path.endsWith("/") ? `${path}index.html` : path);
    if (!existsSync(file)) return false;
    const type = fileHeaders(file)["Content-Type"] ?? "";
    void readFile(file).then((bytes) => send(type, bytes));
    return true;
  });
  await page.goto(host.url);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/isolation.js");
    await navigator.serviceWorker.ready;
  });
  deployed = true;
  const documents = loads(page, () => true);
  await page.goto(`${host.url}first-video/`);
  expect(await isolated(page)).toBe(true);
  // The old worker serves the open page to its end: its files load, and it plays.
  await expect.poll(() => workers(page)).toEqual([["/isolation.js", `/${worker}`]]);
  await plays(page);
  expect(documents.count).toBe(1);
  await page.close();
  // No page is open: the next visit has the new worker, and only it.
  await expect(async () => {
    await using next = await context.newPage();
    await next.goto(`${host.url}first-video/`);
    expect(await workers(next)).toEqual([[`/${worker}`, null]]);
    expect(await isolated(next)).toBe(true);
  }).toPass();
});

/** Opens `video` and waits until the worker makes the page isolated. */
async function openIsolated(page: Page, video: string): Promise<void> {
  await page.goto(`${ISOLATION_SITE}${video}`);
  await waitForPage(page, () => crossOriginIsolated, undefined, { timeout: 30_000 });
}

test("while videos with an embed clip and an m.Image play, each request of the page goes to the origin of the page", async ({
  page,
}) => {
  const origin = new URL(ISOLATION_SITE).origin;
  const others: string[] = [];
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    // A `data:` URL loads nothing. A `blob:` URL has the origin of the page that made it.
    if (url.protocol !== "data:" && url.origin !== origin) others.push(request.url());
  });
  await openIsolated(page, "embed-clip/");
  await plays(page);
  await test.step("a range request for a media file through the worker gives 206 and the asked bytes", async () => {
    const { media } = (await fixtureManifest("embed-clip")).json;
    const file = `embed-clip/${media["embed-clip/clips/demo.mp4"] ?? ""}`;
    expect(await page.evaluate(() => navigator.serviceWorker.controller != null)).toBe(true);
    const answer = await page.evaluate(async (path) => {
      const response = await fetch(new URL(path, document.baseURI), { headers: { Range: "bytes=100-199" } });
      return {
        status: response.status,
        range: response.headers.get("Content-Range"),
        bytes: [...new Uint8Array(await response.arrayBuffer())],
      };
    }, file);
    const whole = await readFile(join(FIXTURES_SITE, file));
    expect(answer.status).toBe(206);
    expect(answer.range).toBe(`bytes 100-199/${String(whole.length)}`);
    expect(answer.bytes).toEqual([...whole.subarray(100, 200)]);
  });
  await openIsolated(page, "image-scene/");
  await plays(page);
  expect(others).toEqual([]);
});
