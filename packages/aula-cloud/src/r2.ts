// Which hosted files R2 has, without their bytes.
//
// - In Cloudflare: the R2 API lists the keys of the bucket, a page of 1,000 at a time.
// - In the local R2 of `wrangler dev`: Wrangler keeps the objects in SQLite and their bytes in
//   files under `.wrangler/state/v3/r2`. `localKeys` reads those keys in one pass, with no
//   process for each key (a Wrangler process takes about 2 s). When the local state is not one
//   that it reads, it checks each key with `wrangler r2 object get --pipe --local`, whose exit
//   code is 0 when the bucket has the key and 1 when it does not.
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** The `fetch` of the R2 API. */
export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

/** The keys of `bucket` of the Cloudflare account `account` that start with `prefix`, with the
 * API token `token`. */
export async function remoteKeys(
  fetch: Fetch,
  account: string,
  token: string,
  bucket: string,
  prefix: string,
): Promise<Set<string>> {
  const keys = new Set<string>();
  let cursor = "";
  for (;;) {
    const query = new URLSearchParams({ prefix, per_page: "1000", ...(cursor === "" ? {} : { cursor }) });
    const url = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/objects?${query.toString()}`;
    const answer = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const body: unknown = await answer.json();
    const result: unknown = Reflect.get(Object(body), "result");
    if (!answer.ok || !Array.isArray(result)) {
      throw new Error(
        `the R2 API gave ${String(answer.status)} for the list of ${bucket}: ${JSON.stringify(Reflect.get(Object(body), "errors"))}. Check that the bucket is there and that the token has Workers R2 Storage Write`,
      );
    }
    for (const object of result) {
      const key: unknown = Reflect.get(Object(object), "key");
      if (typeof key === "string") keys.add(key);
    }
    const info: unknown = Reflect.get(Object(body), "result_info");
    const next: unknown = Reflect.get(Object(info), "cursor");
    if (Reflect.get(Object(info), "is_truncated") !== true || typeof next !== "string" || next === "") return keys;
    cursor = next;
  }
}

/** Whether the local R2 `bucket` has `key`, with `wrangler` (Node and the script of Wrangler), run
 * in `cwd` (a Wrangler project). */
export function hasLocal(
  wrangler: readonly [node: string, script: string],
  cwd: string,
  bucket: string,
  key: string,
  env: NodeJS.ProcessEnv,
): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(wrangler[0], [wrangler[1], "r2", "object", "get", `${bucket}/${key}`, "--pipe", "--local"], {
      cwd,
      env,
      stdio: "ignore",
    });
    child.on("exit", (code) => resolve(code === 0));
  });
}

/** The keys of `keys` that the local R2 `bucket` has, in `cwd` (a Wrangler project). */
export async function localKeys(
  wrangler: readonly [node: string, script: string],
  cwd: string,
  bucket: string,
  keys: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<Set<string>> {
  const kept = new Set<string>();
  if (keys.length === 0) return kept;
  const state = join(cwd, ".wrangler", "state", "v3", "r2");
  const blobs = join(state, bucket, "blobs");
  if (!existsSync(blobs)) return kept;
  const wanted = new Set(keys);
  let readable = false;
  const databases = join(state, "miniflare-R2BucketObject");
  if (existsSync(databases)) {
    for (const file of readdirSync(databases)) {
      if (!file.endsWith(".sqlite")) continue;
      const db = new DatabaseSync(join(databases, file), { readOnly: true });
      try {
        const table = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_mf_objects'").get();
        if (table == null) continue;
        const rows: unknown = db.prepare("SELECT key, blob_id FROM _mf_objects").all();
        if (!Array.isArray(rows)) continue;
        readable = true;
        for (const row of rows) {
          const key: unknown = Reflect.get(Object(row), "key");
          const blob: unknown = Reflect.get(Object(row), "blob_id");
          // A local Wrangler project can have buckets of its own: the blob of the bucket is the
          // one in its folder.
          if (typeof key === "string" && wanted.has(key) && typeof blob === "string" && existsSync(join(blobs, blob))) {
            kept.add(key);
          }
        }
      } finally {
        db.close();
      }
    }
  }
  if (readable) return kept;
  // Eight Wrangler processes at a time: each is a Node process of its own.
  for (let start = 0; start < keys.length; start += 8) {
    const slice = keys.slice(start, start + 8);
    const found = await Promise.all(slice.map((key) => hasLocal(wrangler, cwd, bucket, key, env)));
    for (const [index, key] of slice.entries()) if (found[index] === true) kept.add(key);
  }
  return kept;
}
