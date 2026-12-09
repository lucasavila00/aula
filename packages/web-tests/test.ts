// The `test` of the web tests: Playwright's, with a check on the contexts of the fixtures, and a
// warm page (`warmPage`).
//
// The sites of the tests load the hosted files from the hosts server of the tests (hosts.ts): a
// request of a context to a real host of aula fails the test.
//
// `warmPage` is a new page in one browser context for each worker (#1048). The context keeps its
// HTTP cache and the page's kept files (`aula-assets` in Cache Storage), so a page loads in about a
// third of the time of a page in a new context. In WebKit, the context has a profile on disk, as a
// viewer's browser has: WebKit's ephemeral session loses each entry of Cache Storage at each load
// of a page. Chromium and Firefox keep them in a new context of the browser of the worker.
// Before each test, the fixture clears all other state: the pages, the cookies, the permissions,
// the routes, `localStorage`, IndexedDB and the other caches. Then it checks that the state is
// clean, and fails if not. A test opts in with `warmPage`. A test of a first visit, a download, a
// cache, a reload or the splash takes `page`, in a new context.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, type BrowserContext, type Page, type Request } from "@playwright/test";

import { ASSET_CACHE } from "../aula-app/src/asset-cache.ts";
import { isPublicHost } from "./hosts.ts";

export { expect } from "@playwright/test";

/** Fails the test after `use` when the context asked a real host of aula. */
async function noPublicHost(context: BrowserContext, use: () => Promise<void>): Promise<void> {
  const publicRequests: string[] = [];
  const listener = (request: Request): void => {
    if (isPublicHost(request.url())) publicRequests.push(request.url());
  };
  context.on("request", listener);
  try {
    await use();
  } finally {
    context.off("request", listener);
  }
  if (publicRequests.length > 0) {
    throw new Error(`the page asked a real host of aula, not the hosts of the tests: ${publicRequests.join(", ")}`);
  }
}

/** The state of the origin of the page that a test can leave: what `warmPage` clears. */
interface OriginState {
  localStorage: number;
  sessionStorage: number;
  databases: string[];
  caches: string[];
  /** The kept entries that are not a hosted file (`<host><sha256>/<file>`). */
  foreign: string[];
}

/** Clears the state of the origin of `page` (when `clear`), and gives what is left. The page keeps
 * the hosted files in `cache`: from the hosts of the tests, or from the `aula-assets/` of `aula web`. */
const originState = (page: Page, clear: boolean): Promise<OriginState> =>
  page.evaluate(
    async ({ wipe, cache }) => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- the function runs in the page, with only its own scope
      const hosted = (url: string): boolean => /\/[0-9a-f]{64}\/[^/]+$/.test(new URL(url).pathname);
      if (wipe) {
        localStorage.clear();
        sessionStorage.clear();
        for (const { name } of await indexedDB.databases()) {
          if (name === undefined) continue;
          await new Promise<void>((resolve, reject) => {
            const request = indexedDB.deleteDatabase(name);
            request.addEventListener("success", () => resolve());
            request.addEventListener("error", () =>
              reject(request.error ?? new Error(`the database ${name} was not deleted`)),
            );
          });
        }
        for (const name of await caches.keys()) if (name !== cache) await caches.delete(name);
        const kept = await caches.open(cache);
        for (const request of await kept.keys()) if (!hosted(request.url)) await kept.delete(request);
      }
      const names = await caches.keys();
      const foreign = names.includes(cache)
        ? (await (await caches.open(cache)).keys()).map((request) => request.url).filter((url) => !hosted(url))
        : [];
      return {
        localStorage: localStorage.length,
        sessionStorage: sessionStorage.length,
        databases: (await indexedDB.databases()).map(({ name }) => name ?? ""),
        caches: names.filter((name) => name !== cache),
        foreign,
      };
    },
    { wipe: clear, cache: ASSET_CACHE },
  );

/** A new page of `context`, after the other pages of the context are closed. */
async function onlyPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  for (const open of context.pages()) if (open !== page) await open.close();
  return page;
}

/** A path of the site that is no file: a page of the origin with no app, for `originState`. */
const NO_APP = "aula-warm-page-check";

export const test = base.extend<{ warmPage: Page }, { warmContext: BrowserContext }>({
  context: async ({ context }, use) => {
    await noPublicHost(context, () => use(context));
  },
  warmContext: [
    async ({ playwright, browser, browserName }, use, workerInfo) => {
      // The options of the project (its device and its baseURL), as a new context of it has them.
      const { use: options } = workerInfo.project;
      const device = Object.fromEntries(
        (["baseURL", "viewport", "userAgent", "deviceScaleFactor", "isMobile", "hasTouch"] as const)
          .map((key) => [key, options[key]])
          .filter(([, value]) => value !== undefined),
      );
      if (browserName !== "webkit") {
        const context = await browser.newContext({ ...device, serviceWorkers: "block" });
        await use(context);
        await context.close();
        return;
      }
      const dir = await mkdtemp(join(tmpdir(), "aula-warm-"));
      const context = await playwright.webkit.launchPersistentContext(dir, { ...device, serviceWorkers: "block" });
      await use(context);
      await context.close();
      await rm(dir, { recursive: true, force: true });
    },
    { scope: "worker" },
  ],
  warmPage: async ({ warmContext, baseURL }, use) => {
    if (baseURL === undefined) throw new Error("the project has no baseURL");
    // The context keeps one page open at each moment: WebKit stops the browser of a context with a
    // profile when its last page closes.
    const check = await onlyPage(warmContext);
    await warmContext.unrouteAll({ behavior: "wait" });
    await warmContext.clearCookies();
    await warmContext.clearPermissions();
    await check.goto(new URL(NO_APP, baseURL).href);
    await originState(check, true);
    const left = await originState(check, false);
    const cookies = await warmContext.cookies();
    const clean =
      left.localStorage === 0 &&
      left.sessionStorage === 0 &&
      left.databases.length === 0 &&
      left.caches.length === 0 &&
      left.foreign.length === 0 &&
      cookies.length === 0;
    if (!clean) {
      throw new Error(`the warm context is not clean: ${JSON.stringify({ ...left, cookies: cookies.length })}`);
    }
    const page = await onlyPage(warmContext);
    await noPublicHost(warmContext, () => use(page));
    await onlyPage(warmContext);
  },
});
