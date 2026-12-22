// A worker of the player's pool, an entry file (pool-browser.ts starts it): the entry chunk
// `pool-worker` of the app's build (vite.ts). Its code is in pool-worker-main.ts,
// which it imports with a dynamic import: WebKit fetches the static imports of a module worker
// without the page's service worker, so on a page that the isolation worker (#933) makes
// cross-origin isolated it blocks them (no `Cross-Origin-Embedder-Policy` header). A dynamic
// import goes through the service worker. The build gives the name of the other entry chunk
// (`AULA_FILE_POOL_WORKER_MAIN`, vite.ts). The URL is made at run time: the build does not change
// it into an asset, and adds no import helper (a static import).

// The page can post a task before the import ends: this file keeps the messages until then.

/** The part of the module that this file uses. */
interface Main {
  start(early: readonly MessageEvent[], ready: () => void): Promise<void>;
}

const early: MessageEvent[] = [];
const keep = (event: MessageEvent): void => {
  early.push(event);
};
self.addEventListener("message", keep);
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the entry chunk of pool-worker-main.ts
const main = (await import(/* @vite-ignore */ new URL(AULA_FILE_POOL_WORKER_MAIN, import.meta.url).href)) as Main;
const stopKeeping = (): void => {
  self.removeEventListener("message", keep);
};
await main.start(early, stopKeeping);
