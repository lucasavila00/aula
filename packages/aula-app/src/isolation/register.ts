// The start of cross-origin isolation (#933). The inline script of the page's head (vite.ts, from
// `voiceScript` of src/narrator/early.ts) calls `registerIsolation` before the early download of
// the weight file. A page that its server sends with the isolation headers (`aula web`) is
// isolated at once, and this does nothing. On a static host (GitHub Pages), it registers the
// service worker `isolation.js` (isolation-worker.ts), which adds the headers, and loads the page
// again one time when the worker controls it. When the page cannot be isolated, the app runs as it
// is: `crossOriginIsolated` is false, and each narrator runs on one thread.
//
// The build writes the source of `registerIsolation` into the page (`Function.prototype.toString`),
// so it names nothing outside its body.

/** The browser globals that `registerIsolation` reads: the page passes `window`. */
export interface IsolationPage {
  readonly crossOriginIsolated: boolean;
  readonly isSecureContext: boolean;
  readonly top: unknown;
  readonly self: unknown;
  readonly navigator: { readonly serviceWorker?: IsolationContainer };
  readonly sessionStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  readonly document: {
    readonly baseURI: string;
    readonly documentElement: { setAttribute(name: string, value: string): void };
  };
  readonly location: { reload(): void };
}

/** The attribute of the `<html>` element of a page that will load again because aula asked it
 * (`registerIsolation`, and the check for a stale entry script of aula-web-pages' index.html). The
 * reload stops the work of the page: its fetches, its module imports and its workers fail (Firefox
 * and WebKit fail them at once, while the page still shows). Those errors are not crashes, so the
 * page shows no error screen for them (services.ts, the splash script of splash/markup.ts). The
 * attribute goes with the old document: the new page does not have it. `registerIsolation` writes
 * the name itself, because the build writes its source into the page. */
export const RELOAD_MARK = "data-aula-reload";

/** The parts of `ServiceWorkerContainer` that `registerIsolation` uses. */
export interface IsolationContainer {
  readonly controller: unknown;
  /** A registration, or nothing where a tool blocks service workers (Playwright's
   * `serviceWorkers: "block"` gives a `register` that resolves with nothing). */
  register(url: string): Promise<IsolationRegistration | undefined>;
  addEventListener(type: "controllerchange", listener: () => void): void;
}

/** The parts of `ServiceWorkerRegistration` that `registerIsolation` uses. */
export interface IsolationRegistration {
  readonly installing: IsolationWorker | null;
  readonly waiting: IsolationWorker | null;
}

/** The parts of `ServiceWorker` that `registerIsolation` uses. */
export interface IsolationWorker {
  readonly state: string;
  addEventListener(type: "statechange", listener: () => void): void;
}

/** Makes `page` cross-origin isolated, if it can, and calls `download` (one time) when the page
 * will not load again: so the weight file downloads one time on the first visit.
 *
 * - Isolated already, or it cannot be: no secure context, no service workers, or the page is in a
 *   frame (a frame of another site cannot be isolated unless that site is). It downloads.
 * - The flag `aula-isolation-reload` of `sessionStorage` is set: the page loaded again one time in
 *   this tab. It never loads again, isolated or not (no loop). It downloads.
 * - The worker controls the page, and the page is not isolated: it loads the page again.
 * - Else it registers `isolation.js` at the root of the site (`document.baseURI`, so the page of a
 *   video, with its `<base>`, is in its scope), and loads the page again when the worker controls
 *   it. When the registration fails, or no worker comes to control the page (the worker was
 *   active before: a hard reload skips it), it downloads. */
export function registerIsolation(page: IsolationPage, download: () => void): void {
  const FLAG = "aula-isolation-reload";
  const container = page.navigator.serviceWorker;
  if (page.crossOriginIsolated || !page.isSecureContext || container === undefined || page.top !== page.self) {
    download();
    return;
  }
  if (page.sessionStorage.getItem(FLAG) !== null) {
    download();
    return;
  }
  const reload = (): void => {
    page.sessionStorage.setItem(FLAG, "1");
    // RELOAD_MARK: the errors of the work that the reload stops are not crashes (#1149).
    page.document.documentElement.setAttribute("data-aula-reload", "");
    page.location.reload();
  };
  if (container.controller) {
    reload();
    return;
  }
  container.addEventListener("controllerchange", reload);
  container.register(new URL("isolation.js", page.document.baseURI).href).then(
    (registration) => {
      const worker = registration?.installing ?? registration?.waiting ?? null;
      if (worker === null) {
        download();
        return;
      }
      worker.addEventListener("statechange", () => {
        // `activated` comes after `clients.claim()`: with no controller, none will come.
        if (worker.state === "redundant" || (worker.state === "activated" && !container.controller)) download();
      });
    },
    () => {
      download();
    },
  );
}
