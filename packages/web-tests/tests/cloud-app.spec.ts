import { readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import type { CodeProps } from "aula-cloud-core";

import { sendFile } from "../site-server.ts";

// The web app of aula-cloud when a chunk of its code is missing (ADR 43): it asks the server with an
// Inertia visit. The server here is only the Inertia protocol and the files of the web app, with
// the page of a code file: its colours are chunks. cloud.spec.ts tests the real Worker.

const CLIENT = fileURLToPath(new URL("../../aula-cloud-client/dist/app/", import.meta.url));
const PAGE = "/projects/demo-videos/code";
/** The code page of the Storybook and its repository. The URL is not a literal: TypeScript does not
 * check the React files of that package with the options of this one. */
const FIXTURES = new URL("../../aula-storybook/src/cloud/fixtures.ts", import.meta.url).href;
const {
  codeFileWriter,
  storyArtifacts,
}: { codeFileWriter: CodeProps; storyArtifacts: { fetch(input: URL): Promise<Response> } } = await import(FIXTURES);

/** A server of the web app whose chunks are missing. With `deploys`, the server has a new version
 * from the first question of a chunk, and the pages of the new version have their chunks. */
async function appServer(deploys: boolean) {
  let version = "1.0.0";
  /** The version of the last document. */
  let opened = version;
  const manifest: Record<string, { file: string; isEntry?: boolean | null | undefined }> = JSON.parse(
    readFileSync(join(CLIENT, ".vite/manifest.json"), "utf8"),
  );
  const script = Object.values(manifest).find((one) => one.isEntry === true)?.file ?? "";
  const visits: string[] = [];
  const answer = async (url: URL, inertia: string | null, response: ServerResponse): Promise<void> => {
    if (url.pathname.startsWith("/api/artifacts")) {
      const got = await storyArtifacts.fetch(url);
      response.writeHead(got.status, { "Content-Type": got.headers.get("content-type") ?? "text/plain" });
      response.end(Buffer.from(await got.arrayBuffer()));
      return;
    }
    if (url.pathname.startsWith("/app/")) {
      const missing = url.pathname.startsWith("/app/assets/") && opened === "1.0.0";
      if (missing && deploys) version = "1.0.1";
      sendFile(response, join(CLIENT, missing ? "none" : url.pathname.slice("/app/".length)));
      return;
    }
    const page = JSON.stringify({
      component: "Code",
      props: { errors: {}, ...codeFileWriter },
      url: url.pathname,
      version,
    });
    if (inertia != null) {
      visits.push(url.pathname);
      if (inertia !== version) {
        response.writeHead(409, { "X-Inertia-Location": url.href });
        response.end();
        return;
      }
      response.writeHead(200, { "Content-Type": "application/json", "X-Inertia": "true", Vary: "X-Inertia" });
      response.end(page);
      return;
    }
    opened = version;
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(`<!doctype html><html><head><script type="module" src="/app/${script}"></script></head>
<body><script data-page="app" type="application/json">${page.replaceAll("<", "\\u003c")}</script><div id="app"></div></body></html>`);
  };
  const server = createServer((request, response) => {
    const header = request.headers["x-inertia-version"];
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? ""}`);
    void answer(url, typeof header === "string" ? header : null, response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address == null || typeof address === "string") throw new Error("the server has no port");
  return {
    url: `http://127.0.0.1:${String(address.port)}${PAGE}`,
    visits,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

test("a missing chunk and a new version: the web app loads its page in full", async ({ page }) => {
  let loads = 0;
  await using app = await appServer(true);
  page.on("request", (request) => {
    if (request.isNavigationRequest()) loads += 1;
  });
  await page.goto(app.url);
  await expect.poll(() => loads).toBe(2);
  await expect(page.locator(".shiki").first()).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(app.visits).toEqual([PAGE]);
});

test("a missing chunk and the same version: the web app shows the error and does not load again", async ({ page }) => {
  let loads = 0;
  await using app = await appServer(false);
  page.on("request", (request) => {
    if (request.isNavigationRequest()) loads += 1;
  });
  await page.goto(app.url);
  await expect(page.getByRole("alert")).toContainText("/app/assets/");
  expect(loads).toBe(1);
  expect(app.visits).toEqual([PAGE]);
});
