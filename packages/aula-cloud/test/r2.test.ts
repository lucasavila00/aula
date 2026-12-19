import { spawnSync } from "node:child_process";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { env as environment, execPath } from "node:process";

import { expect, test } from "vitest";

import { has } from "../src/r2.ts";

const require = createRequire(import.meta.url);
const WRANGLER = [execPath, join(dirname(require.resolve("wrangler/package.json")), "bin/wrangler.js")] as const;

test("has tells a key that R2 has from one that it does not have", async () => {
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
  expect(await has(WRANGLER, temp.path, "bundles", "hosted/missing", "--local", env)).toBe(false);
  const put = spawnSync(
    WRANGLER[0],
    [WRANGLER[1], "r2", "object", "put", "bundles/hosted/there", "--file", "file", "--local"],
    {
      cwd: temp.path,
      env,
    },
  );
  expect(put.status).toBe(0);
  expect(await has(WRANGLER, temp.path, "bundles", "hosted/there", "--local", env)).toBe(true);
}, 60_000);
