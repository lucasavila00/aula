import { spawnSync } from "node:child_process";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { env as environment, execPath } from "node:process";

import { expect, test } from "vitest";

import { type Fetch, hasLocal, localKeys, remoteKeys } from "../src/r2.ts";

const require = createRequire(import.meta.url);
const WRANGLER = [execPath, join(dirname(require.resolve("wrangler/package.json")), "bin/wrangler.js")] as const;

test("hasLocal and localKeys tell the keys that R2 has from the ones that it does not have", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-r2-"));
  await writeFile(
    join(temp.path, "wrangler.jsonc"),
    JSON.stringify({
      name: "r2",
      compatibility_date: "2026-01-01",
      r2_buckets: [{ binding: "B", bucket_name: "bundles" }],
    }),
  );
  await writeFile(join(temp.path, "file"), "bytes");
  const env = { ...environment, WRANGLER_SEND_METRICS: "false" };
  expect(await hasLocal(WRANGLER, temp.path, "bundles", "hosted/missing", env)).toBe(false);
  const put = spawnSync(
    WRANGLER[0],
    [WRANGLER[1], "r2", "object", "put", "bundles/hosted/there", "--file", "file", "--local"],
    {
      cwd: temp.path,
      env,
    },
  );
  expect(put.status).toBe(0);
  expect(await hasLocal(WRANGLER, temp.path, "bundles", "hosted/there", env)).toBe(true);
  expect(await localKeys(WRANGLER, temp.path, "bundles", ["hosted/there", "hosted/missing"], env)).toEqual(
    new Set(["hosted/there"]),
  );
}, 60_000);

test("remoteKeys reads each page of the list of the R2 API, with the token", async () => {
  const pages: Record<string, unknown> = {
    "": { success: true, result: [{ key: "hosted/a/x" }], result_info: { is_truncated: true, cursor: "c1" } },
    c1: { success: true, result: [{ key: "hosted/b/y" }], result_info: { is_truncated: false, cursor: "" } },
  };
  const asked: string[] = [];
  const fetch: Fetch = async (url, init) => {
    asked.push(`${url} ${init.headers["Authorization"] ?? ""}`);
    const cursor = new URL(url).searchParams.get("cursor") ?? "";
    return Response.json(pages[cursor]);
  };
  expect(await remoteKeys(fetch, "acc", "tok", "bundles", "hosted/")).toEqual(new Set(["hosted/a/x", "hosted/b/y"]));
  expect(asked).toEqual([
    "https://api.cloudflare.com/client/v4/accounts/acc/r2/buckets/bundles/objects?prefix=hosted%2F&per_page=1000 Bearer tok",
    "https://api.cloudflare.com/client/v4/accounts/acc/r2/buckets/bundles/objects?prefix=hosted%2F&per_page=1000&cursor=c1 Bearer tok",
  ]);
});

/** The R2 API of an account with no bucket. */
const notFound: Fetch = async () =>
  Response.json(
    { success: false, errors: [{ code: 10006, message: "bucket not found" }], result: null },
    { status: 404 },
  );

test("remoteKeys stops with the errors of the R2 API", async () => {
  await expect(remoteKeys(notFound, "acc", "tok", "bundles", "hosted/")).rejects.toThrow("bucket not found");
});
