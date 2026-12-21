// The preview of the built sites in the web tests (playwright.config.ts): as `aula dev` does, it
// sends the cross-origin isolation headers, so each page is isolated on its first load and needs
// no service worker (#1315: a page that is not isolated shows the error screen and plays nothing).
// isolation.spec.ts and voices-site.spec.ts use their own server with no headers, to check that
// error and the service worker of a static host.
//
// Also as `aula dev` does, it answers every request with the whole file, never 304: Vite's preview
// sends a 304 without the headers above, and WebKit then refuses a worker whose script it
// revalidates ("Worker load was blocked by Cross-Origin-Embedder-Policy", #1530). The tests did not
// see it while they routed the hosts, because Playwright turns the browser's HTTP cache off for a
// context with a route.
import type { IncomingMessage } from "node:http";

/** The part of Vite's preview server that the plugin uses (this package does not depend on Vite). */
interface PreviewServer {
  middlewares: { use(handle: (request: IncomingMessage, response: unknown, next: () => void) => void): void };
}

const wholeFiles = {
  name: "whole-files",
  configurePreviewServer: (server: PreviewServer) => {
    server.middlewares.use((request, _response, next) => {
      delete request.headers["if-none-match"];
      delete request.headers["if-modified-since"];
      next();
    });
  },
};

const config = {
  appType: "mpa",
  plugins: [wholeFiles],
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  },
};
export default config;
