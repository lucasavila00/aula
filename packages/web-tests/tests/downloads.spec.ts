import { once } from "node:events";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { SITE_WEIGHTS } from "../hosts.ts";
import { FIXTURES_SITE } from "../sites.ts";
import { AULA_VOICE_WEIGHTS } from "aula-voice";

// The page's download of aula-voice's weight file (#1530): one try, with no retry and no fallback.
// A real HTTP server of the test serves the site of the fixtures (`aula site --copy-assets`, with
// the headers of `aula web`), and breaks the answer for the weight file in `aula-assets/`: a body
// with another SHA-256, or a connection that closes in the middle of the body. Each stops the app
// with the error screen, which names the URL of the file, and the page keeps no copy.

/** The content types of the files of the site. */
const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
};

/** A server of the site of the fixtures on a free port, whose answer for the weight file is
 * `weights`. Its disposal closes it. */
async function brokenSite(weights: (response: ServerResponse) => void) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://site").pathname);
    if (path === `/${SITE_WEIGHTS}`) {
      weights(response);
      return;
    }
    const file = normalize(join(FIXTURES_SITE, path.endsWith("/") ? `${path}index.html` : path));
    if (!existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
      "Cache-Control": "no-cache",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    response.end(readFileSync(file));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address == null || typeof address === "string") throw new Error("the server of the site has no port");
  const url = `http://127.0.0.1:${String(address.port)}/`;
  return {
    url,
    weights: `${url}${SITE_WEIGHTS}`,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

/** The headers of the weight file. */
const WEIGHT_HEADERS = {
  "Content-Type": "application/octet-stream",
  "Content-Length": String(AULA_VOICE_WEIGHTS.bytes),
  "Cross-Origin-Resource-Policy": "same-origin",
};

/** The error screen of `page`, with `message` in it. */
async function errorScreen(page: Page, message: string): Promise<void> {
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 2 * 60_000 });
  await expect(screen).toContainText(message);
  await expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
}

/** The bytes of the page's kept copy of the file at `url` (0 when there is none). */
const kept = (page: Page, url: string): Promise<number> =>
  page.evaluate(async (at) => {
    const copy = await (await caches.open("aula-assets")).match(at);
    return copy ? (await copy.arrayBuffer()).byteLength : 0;
  }, url);

/** The requests of `page` for `url`. */
function requests(page: Page, url: string): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (request.url() === url) seen.push(url);
  });
  return seen;
}

test("a weight file with another SHA-256 stops the app with the error screen, which names its URL, and is not kept", async ({
  page,
}) => {
  await using site = await brokenSite((response) => {
    response.writeHead(200, WEIGHT_HEADERS);
    response.end(Buffer.alloc(AULA_VOICE_WEIGHTS.bytes));
  });
  const asked = requests(page, site.weights);
  await page.goto(`${site.url}bank-funding-and-solvency/`);
  await errorScreen(page, `${site.weights}: the file has the SHA-256`);
  expect(asked).toEqual([site.weights]);
  expect(await kept(page, site.weights)).toBe(0);
});

test("a weight file whose connection closes in the middle stops the app with the error screen, which names its URL, with no retry", async ({
  page,
}) => {
  await using site = await brokenSite((response) => {
    response.writeHead(200, WEIGHT_HEADERS);
    response.write(Buffer.alloc(1024 * 1024));
    response.destroy();
  });
  const asked = requests(page, site.weights);
  await page.goto(`${site.url}bank-funding-and-solvency/`);
  await errorScreen(page, site.weights);
  expect(asked).toEqual([site.weights]);
  expect(await kept(page, site.weights)).toBe(0);
});
