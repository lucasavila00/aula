// The start of cross-origin isolation (#933). The inline script of the page's head (vite.ts, the
// bundle of src/narrator/voice-request.ts) calls `registerIsolation` before the early download of
// the weight file. A page that its server sends with the isolation headers (`aula dev`) is
// isolated at once, and this does nothing. On a static host (GitHub Pages), it registers the
// service worker `isolation-<hash>.js` (isolation-worker.ts), which adds the headers, and loads the page
// again one time when the worker controls it. When the page cannot be isolated and will not load
// again, it calls `failed` instead of `download`: there is no voice fallback (#1315), so the app
// shows its error screen and plays nothing.
//
// esbuild bundles this module into that inline script: it imports only a leaf module, so the script
// stays small.

import { settled } from "aula-engine/errors";

/** The browser globals that `registerIsolation` reads: the page passes `window`. */
export interface IsolationPage {
  readonly crossOriginIsolated: boolean;
  readonly isSecureContext: boolean;
  readonly top: unknown;
  readonly self: unknown;
  readonly navigator: { readonly serviceWorker?: IsolationContainer | null | undefined };
  readonly sessionStorage: {
    getItem(key: string): string | null | undefined;
    setItem(key: string, value: string): void;
  };
  readonly document: {
    readonly baseURI: string;
    readonly URL: string;
    readonly documentElement: { setAttribute(name: string, value: string): void };
  };
  readonly location: { reload(): void };
}

/** The attribute of the `<html>` element of a page that will load again because aula asked it
 * (`registerIsolation`, and `loadNewVersion` of src/site-version.ts). The
 * reload stops the work of the page: its fetches, its module imports and its workers fail (Firefox
 * and WebKit fail them at once, while the page still shows). Those errors are not crashes, so the
 * page shows no error screen for them (services.ts, the splash script of splash/markup.ts). Its value
 * is the URL that loads: `loadNewVersion` compares it with the page that the person opened since. The
 * attribute goes with the old document: the new page does not have it. `registerIsolation` writes
 * the name itself, because the build writes its source into the page. */
export const RELOAD_MARK = "data-aula-reload";

/** The attribute of the `<html>` element of a page that will not be isolated (`failed` of the
 * early script sets it before it throws, early.ts): the app reads it at its start,
 * for a failure that came before its own error handler was there. A failure that comes later
 * reaches the same handler as the throw. */
export const ISOLATION_FAIL_MARK = "data-aula-isolation-failed";

/** The parts of `ServiceWorkerContainer` that `registerIsolation` uses. */
export interface IsolationContainer {
  readonly controller: unknown;
  /** A registration, or nothing where a tool blocks service workers (Playwright's
   * `serviceWorkers: "block"` gives a `register` that resolves with nothing). */
  register(url: string): Promise<IsolationRegistration | undefined | null>;
  addEventListener(type: "controllerchange", listener: () => void): void;
}

/** The parts of `ServiceWorkerRegistration` that `registerIsolation` uses. */
export interface IsolationRegistration {
  /** The worker that serves the pages now: the pages of a first visit have none. */
  readonly active: unknown;
  readonly installing: IsolationWorker | null | undefined;
  readonly waiting: IsolationWorker | null | undefined;
}

/** The parts of `ServiceWorker` that `registerIsolation` uses. */
export interface IsolationWorker {
  readonly state: string;
  addEventListener(type: "statechange", listener: () => void): void;
}

/** Makes `page` cross-origin isolated, if it can, with the service worker `worker` (its file name at
 * the site root). It calls exactly one of `download` and `failed` when the page will not load again, and neither while a load again is still to come:
 * `download` (one time) so the weight file downloads one time on the first visit, `failed` when
 * the page stays not isolated (#1315). While the worker is on its way, neither: the page loads
 * again and decides there.
 *
 * - Isolated already: it downloads. A worker that controls the page can be the worker of an earlier
 *   build, whose file has another name, so the page registers `worker`. The folder gives the scope:
 *   `worker` waits in the same registration, and replaces the earlier one when no page of the site
 *   is open.
 * - It cannot be isolated: no secure context, no service workers, or the page is in a frame (a frame
 *   of another site cannot be isolated unless that site is): it fails.
 * - The flag `aula-isolation-reload` of the site (after the path of its root) of `sessionStorage`
 *   is set: a page of this site loaded again one time in this tab. It never loads again, isolated or not (no loop): not isolated, it fails.
 * - The worker controls the page, and the page is not isolated: it loads the page again.
 * - Else it registers `worker` at the root of the site (`document.baseURI`, so the page of a
 *   video, with its `<base>`, is in its scope), and loads the page again when the worker controls
 *   it. When the registration fails, or no worker comes to control the page (a worker was
 *   active before: a hard reload skips it), it fails. */
export function registerIsolation(page: IsolationPage, worker: string, download: () => void, failed: () => void): void {
  const container = page.navigator.serviceWorker;
  const url = new URL(worker, page.document.baseURI).href;
  if (page.crossOriginIsolated) {
    // The page needs nothing of `worker`: when its file does not load, the earlier worker still adds
    // the headers, and the next load of a page registers `worker` again.
    if (container?.controller) void settled(container.register(url));
    download();
    return;
  }
  if (!page.isSecureContext || container == null || page.top !== page.self) {
    failed();
    return;
  }
  // The flag of this site only (#1528): the sites of one origin share the tab's `sessionStorage`,
  // and each site has its own worker, so a load again on one site says nothing about another. Its
  // key is `siteKey` of src/site-key.ts, written here because the build writes this body alone.
  const FLAG = new URL("./", page.document.baseURI).pathname + "aula-isolation-reload";
  if (page.sessionStorage.getItem(FLAG) != null) {
    failed();
    return;
  }
  const reload = (): void => {
    page.sessionStorage.setItem(FLAG, "1");
    // RELOAD_MARK: the errors of the work that the reload stops are not crashes (#1149).
    page.document.documentElement.setAttribute("data-aula-reload", page.document.URL);
    page.location.reload();
  };
  if (container.controller) {
    reload();
    return;
  }
  container.addEventListener("controllerchange", reload);
  container.register(url).then(
    (registration) => {
      const installed = registration?.installing ?? registration?.waiting;
      if (installed == null || registration?.active != null) {
        failed();
        return;
      }
      installed.addEventListener("statechange", () => {
        // `activated` comes after `clients.claim()`: with no controller, none will come.
        if (installed.state === "redundant" || (installed.state === "activated" && !container.controller)) failed();
      });
    },
    () => {
      failed();
    },
  );
}
