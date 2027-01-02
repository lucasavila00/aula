// A server of the web app of aula-cloud for the tests: only the Inertia protocol and the files of the web app, with
// pages that the test gives (cloud-app.spec.ts, video-page.spec.ts). cloud.spec.ts tests the real server.
// build-sites.ts builds the web app.
import { readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import * as consumers from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { KUMO_BODY } from "aula-ui/kumo";
import { PAGE_STYLE } from "aula-ui/page-tokens";

import { MODE_SCRIPT } from "aula-cloud-client/appearance";
import { fileLinesOf } from "aula-storybook/cloud/repository";
import type { Has } from "./hosted-media.ts";
import { fileHeaders, sendFile, siteServer } from "./site-server.ts";

/** The folder of the built web app and card. */
export const CLIENT = dirname(fileURLToPath(import.meta.resolve("aula-cloud-client/card.html")));

/** The message of a player whose file did not load. */
export const FILE_MISSING = { type: "aula-file-missing", file: "a.js" };

/** The answer of the server of the web app: the Inertia page of `path`, and what the server is. */
export interface App {
  /** The version of the web app on the server now. */
  version: string;
  /** The URL (path and query) of each Inertia visit. */
  visits: string[];
}

/** The page of a path, for the query and the body of its request. An action answers with the page of another
 * `url`. */
export interface Shown {
  component: string;
  props: (query: URLSearchParams, body: unknown) => object;
  /** The prop that the browser keeps while its key stays the same (`Props::once` of `aula_inertia`). */
  once?: (() => { prop: string; key: string }) | null | undefined;
  url?: string | ((query: URLSearchParams) => string) | null | undefined;
  /** The status of an answer that the server makes before it compares the version: the error page of a path that does
   * not exist or of a refusal, and each answer of an action. */
  status?: number | null | undefined;
  /** Another URL in place of the page: 303 after an action that the server ran, or 409 when the sign-in ended. */
  sends?: { status: 303 | 409; url: string } | null | undefined;
}

/** The server of the web app, with `props` as the page of each path. `log` answers for the log of a run. */
export async function appServer(
  app: App,
  pages: Record<string, Shown>,
  has: Has,
  log?: ((after: string, response: ServerResponse) => void) | null | undefined,
) {
  const manifest: Record<string, { file: string; isEntry?: boolean | null | undefined }> = JSON.parse(
    readFileSync(join(CLIENT, "app/.vite/manifest.json"), "utf8"),
  );
  const script = Object.values(manifest).find((one) => one.isEntry === true)?.file ?? "";
  // With no style, the backdrop of a dialog is over the dialog.
  const style = readdirSync(join(CLIENT, "app")).find((file) => file.endsWith(".css")) ?? "";
  const answer = (path: string, response: ServerResponse, request: IncomingMessage): boolean => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? ""}`);
    if (log != null && path.endsWith("/log")) {
      log(url.searchParams.get("after") ?? "", response);
      return true;
    }
    if (path === "/lines") {
      response.end(JSON.stringify(fileLinesOf(url.searchParams)));
      return true;
    }
    if (path.startsWith("/app/")) {
      sendFile(response, join(CLIENT, has(path) ? path : "none"));
      return true;
    }
    const html = (content: string): true => {
      response.writeHead(200, fileHeaders("index.html"));
      response.end(`<!doctype html><html>${content}</html>`);
      return true;
    };
    // A page that is no player and sends the message of one.
    if (path === "/other")
      return html(
        `<script>parent.postMessage(${JSON.stringify(FILE_MISSING)}, "*"); parent.postMessage("sent", "*")</script>`,
      );
    // An action that the test gives no page for changes nothing: the server sends the browser back to its page.
    const from = request.method === "POST" ? new URL(request.headers.referer ?? url) : null;
    const back = from == null ? null : pages[from.pathname];
    const shown = pages[path] ?? (from == null || back == null ? null : { url: from.pathname + from.search, ...back });
    if (shown == null) return false;
    const query = pages[path] == null && from != null ? from.searchParams : url.searchParams;
    void consumers.text(request).then((sent) => {
      const body: unknown = sent === "" ? null : JSON.parse(sent);
      const props: Record<string, unknown> = { errors: {}, ...shown.props(query, body) };
      const once = shown.once?.();
      const kept = request.headers["x-inertia-except-once-props"]?.toString().split(",") ?? [];
      if (once != null && kept.includes(once.key)) delete props[once.prop];
      const page = {
        component: shown.component,
        props,
        url: (typeof shown.url === "function" ? shown.url(query) : shown.url) ?? url.pathname + url.search,
        version: app.version,
        ...(once == null ? {} : { onceProps: { [once.key]: { prop: once.prop } } }),
      };
      const visit = request.headers["x-inertia-version"];
      if (visit == null) {
        const data = JSON.stringify(page).replaceAll("<", "\\u003c");
        html(`<head><meta name="viewport" content="width=device-width, initial-scale=1"><script>${MODE_SCRIPT}</script><style>${PAGE_STYLE}</style><link rel="stylesheet" href="/app/${style}"><script type="module" src="/app/${script}"></script></head>
<body class="bg-kumo-base font-app text-kumo-default ${KUMO_BODY}"><script data-page="app" type="application/json">${data}</script><div id="app"></div></body>`);
        return;
      }
      app.visits.push(url.pathname + url.search);
      if (shown.sends != null) {
        const { status, url: to } = shown.sends;
        response.writeHead(status, { [status === 303 ? "Location" : "X-Inertia-Location"]: to });
        response.end();
        return;
      }
      if (shown.status == null && visit !== app.version) {
        response.writeHead(409, { "X-Inertia-Location": url.href });
        response.end();
        return;
      }
      // A partial reload gets only the props that it asks for, and the errors. An answer with another component has all.
      const only = request.headers["x-inertia-partial-data"]?.toString().split(",");
      if (only != null && request.headers["x-inertia-partial-component"] === shown.component)
        page.props = Object.fromEntries(
          Object.entries(props).filter(([name]) => name === "errors" || only.includes(name)),
        );
      response.writeHead(shown.status ?? 200, {
        "Content-Type": "application/json",
        "X-Inertia": "true",
        Vary: "X-Inertia",
      });
      response.end(JSON.stringify(page));
    });
    return true;
  };
  return siteServer(CLIENT, answer);
}
