// A real HTTP server of the test that serves a built site from its folder, and lets the test answer some paths
// itself (downloads.spec.ts, bundles.spec.ts). A site whose browser speaks gets the headers of cross-origin isolation
// (`fileHeaders`). A prebuilt site needs none (`plainHeaders`).
import { once } from "node:events";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";

/** The content types of the files of the site. */
const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
};

/** The headers of a file of the site. */
type Headers = (file: string) => Record<string, string>;

/** The headers of a file of the site on a static server with no special headers. */
export const plainHeaders = (file: string): Record<string, string> => ({
  "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
  "Cache-Control": "no-cache",
});

/** The headers of a file of the site: its type, and the headers of cross-origin isolation. */
export const fileHeaders = (file: string): Record<string, string> => ({
  ...plainHeaders(file),
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
});

/** The part of `file` that the header `Range` of `request` asks for (`bytes=<first>-<last>`). Null with no such header. */
export function partOf(request: IncomingMessage, file: string) {
  const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? "");
  if (range == null) return null;
  const bytes = readFileSync(file);
  const [first, last] = [Number(range[1]), Math.min(Number(range[2]), bytes.length - 1)];
  const headers = { "Content-Range": `bytes ${String(first)}-${String(last)}/${String(bytes.length)}` };
  return { first, last, headers, bytes: bytes.subarray(first, last + 1) };
}

/** Answers `response` with the file `file` or the part that its request asks for, and its `headers` (none: `fileHeaders`), or
 * with 404 when it is not a file. */
export function sendFile(response: ServerResponse, file: string, headers?: Headers | null | undefined): void {
  if (!existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404);
    response.end();
    return;
  }
  const part = partOf(response.req, file);
  response.writeHead(part == null ? 200 : 206, { ...(headers ?? fileHeaders)(file), ...part?.headers });
  response.end(part?.bytes ?? readFileSync(file));
}

/** A server of the site in `folder` on a free port. `answer` answers a path (decoded, from `/`)
 * and gives true, or gives false for the file of the site, which has `headers` (none:
 * `fileHeaders`). Its disposal closes it. */
export async function siteServer(
  folder: string,
  answer: (path: string, response: ServerResponse, request: IncomingMessage) => boolean,
  headers?: Headers | null | undefined,
) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://site").pathname);
    if (answer(path, response, request)) return;
    sendFile(response, normalize(join(folder, path.endsWith("/") ? `${path}index.html` : path)), headers);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address == null || typeof address === "string") throw new Error("the server of the site has no port");
  return {
    url: `http://127.0.0.1:${String(address.port)}/`,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
