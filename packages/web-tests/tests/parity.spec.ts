import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";

import { expect, test } from "../test.ts";
import { HOSTS_ID } from "../../aula-narration/src/assets.ts";
import { EXAMPLES_SITE } from "../sites.ts";

// `aula web` serves the files of `aula site` (ADR 04): each file of the site that `aula site
// examples` wrote (sites.ts) has the same bytes on `aula web examples` (the node group). The one
// allowed difference in the files: the pages of `aula web` load the hosted files from the server's
// `aula-assets/`, so the element of the hosts (`HOSTS_ID`) differs.

/** Why a test runs in Chromium only: it makes HTTP requests and reads files, with no page, so the
 * browser does not change its result (#1035). */
const ONE_BROWSER = "HTTP requests and files only: the browser does not change the result";

/** The element of the hosts of a page. */
const HOSTS = new RegExp(`<script id="${HOSTS_ID}"[^>]*>[^<]*</script>`);

/** The files of `folder`, as paths from it with `/`. */
async function files(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(folder.length + 1)
        .split(sep)
        .join("/"),
    )
    .toSorted();
}

test("each file of the site of examples has the same bytes on aula web, apart from the hosts of the pages", async ({
  request,
  browserName,
}) => {
  test.skip(browserName !== "chromium", ONE_BROWSER);
  test.setTimeout(3 * 60_000);
  const paths = await files(EXAMPLES_SITE);
  expect(paths).toContain("index.html");
  expect(paths).toContain("bundle.json");
  for (const file of paths) {
    const url = `/${file.split("/").map(encodeURIComponent).join("/")}`;
    const response = await request.get(url);
    expect(response.status(), url).toBe(200);
    const served = await response.body();
    const written = await readFile(join(EXAMPLES_SITE, ...file.split("/")));
    if (file.endsWith(".html")) {
      const page = (bytes: Buffer): string => bytes.toString("utf8").replace(HOSTS, "");
      expect(page(served), url).toBe(page(written));
      expect(served.toString("utf8"), url).toMatch(HOSTS);
    } else {
      expect(served.equals(written), url).toBe(true);
    }
  }
});
