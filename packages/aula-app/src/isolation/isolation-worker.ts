// The service worker of cross-origin isolation (#933). A static host such as GitHub Pages cannot
// set response headers, and a page gets `SharedArrayBuffer` (WebAssembly threads) only when its
// responses have `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy`. This worker
// adds them to each response of the site, and leaves the requests to other origins to the
// browser. The build writes it as `isolation.js` at the root of the
// app's output (vite.ts), and `register.ts` registers it. It keeps no cache and has no app code, so
// an old copy of it after a deploy only adds the same headers.
//
// The file is a classic script: it has no import and no export.

/** The headers of an isolated page. aula's pages load files of their own origin, and the hosted
 * files (#956) with CORS (`fetch`), which `require-corp` accepts. So `require-corp` blocks
 * nothing, and it works in Safari, which has no `credentialless`. */
const ISOLATION_HEADERS: readonly (readonly [string, string])[] = [
  ["Cross-Origin-Opener-Policy", "same-origin"],
  ["Cross-Origin-Embedder-Policy", "require-corp"],
  ["Cross-Origin-Resource-Policy", "same-origin"],
];

/** The parts of an `ExtendableEvent` that the worker uses (the page's type library has no service
 * worker types). */
interface LifeEvent extends Event {
  waitUntil(done: Promise<unknown>): void;
}

/** The parts of a `FetchEvent` that the worker uses. */
interface RequestEvent extends Event {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}

/** The parts of `ServiceWorkerGlobalScope` that the worker uses. */
interface WorkerScope {
  readonly location: { readonly origin: string };
  skipWaiting(): Promise<void>;
  readonly clients: { claim(): Promise<void> };
  addEventListener(type: "install" | "activate", listener: (event: LifeEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: RequestEvent) => void): void;
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page's type library types `self` as a window
const scope = self as unknown as WorkerScope;

/** The statuses of a response that has no body. `new Response` refuses a body with them, also an
 * empty one. WebKit gives the worker a 304 when the browser's cache asks the server if a file
 * changed. */
const NO_BODY = [101, 103, 204, 205, 304];

/** The response with the isolation headers: the same status, status text and body stream (never
 * a buffer: a weight file is tens of MB, and a range request keeps its 206 and its headers). An
 * opaque response (status 0: a redirect of a navigation, or a file of another origin) goes back
 * as it is. */
function isolated(response: Response): Response {
  if (response.status === 0) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of ISOLATION_HEADERS) headers.set(name, value);
  const body = NO_BODY.includes(response.status) ? null : response.body;
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

scope.addEventListener("install", (event) => {
  event.waitUntil(scope.skipWaiting());
});

scope.addEventListener("activate", (event) => {
  event.waitUntil(scope.clients.claim());
});

scope.addEventListener("fetch", (event) => {
  const request = event.request;
  // A file of another origin (a hosted file, #956): the browser fetches it and does the CORS
  // check. The worker adds nothing to it.
  if (new URL(request.url).origin !== scope.location.origin) return;
  // The browser refuses a fetch of `only-if-cached` that is not `same-origin`: leave it to the
  // browser.
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;
  event.respondWith(fetch(request).then(isolated));
});
