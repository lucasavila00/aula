// The hosts server of the web tests (hosts.ts): `node hosts-server.ts` serves each file of the
// asset cache (`<cache>/<sha256>/<file>`) at `/<family>/<sha256>/<file>` on `HOSTS_PORT`, for
// each family of hosted files (`TEST_HOSTS`). It sends the headers of the real hosts (GitHub
// Pages): `Access-Control-Allow-Origin: *` and `Cache-Control: max-age=600`. A path that is not a
// file of the cache is 404. `/` answers 200: Playwright waits for it before the tests.
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

import { ASSETS } from "../dev-scripts/assets.ts";
import { HOSTS_PORT, TEST_HOSTS } from "./hosts.ts";

const FAMILIES = new Set(Object.values(TEST_HOSTS).map((host) => new URL(host).pathname.split("/")[1]));

/** The file of the asset cache at the path `pathname`, or null when the path names none. */
function cached(pathname: string): string | null {
  const [, family, sha256, file, ...more] = pathname.split("/");
  if (!FAMILIES.has(family) || sha256 === undefined || file === undefined || more.length > 0) return null;
  if (!/^[0-9a-f]{64}$/.test(sha256) || !/^[\w.-]+$/.test(file) || file.startsWith(".")) return null;
  return path.join(ASSETS, sha256, file);
}

const server = createServer((request, response) => {
  const cors = { "Access-Control-Allow-Origin": "*" };
  const pathname = new URL(request.url ?? "/", "http://hosts").pathname;
  if (pathname === "/") {
    response.writeHead(200, { ...cors, "Content-Type": "text/plain" }).end("the hosts of the web tests\n");
    return;
  }
  const file = cached(pathname);
  const missing = (): void => {
    response.writeHead(404, cors).end();
  };
  if (file === null || (request.method !== "GET" && request.method !== "HEAD")) {
    missing();
    return;
  }
  // A missing file is 404; another error of the file system stops the server, with its error.
  const found = statSync(file, { throwIfNoEntry: false });
  if (found?.isFile() !== true) {
    missing();
    return;
  }
  response.writeHead(200, {
    ...cors,
    "Cache-Control": "max-age=600",
    "Content-Type": "application/octet-stream",
    "Content-Length": String(found.size),
  });
  if (request.method === "HEAD") response.end();
  else createReadStream(file).pipe(response);
});
server.listen(HOSTS_PORT, "127.0.0.1");
