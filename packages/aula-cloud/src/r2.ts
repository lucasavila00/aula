// Which hosted files R2 has, without their bytes.
//
// - In Cloudflare: the R2 API lists the keys of the bucket, a page of 1,000 at a time.
// - In the local R2 of `wrangler dev`: `wrangler r2 object get --pipe` exits with 0 when the
//   bucket has the key, and with 1 when it does not. Its output is no answer: for a missing key it
//   writes an empty line to stdout too. A local read costs only a read of a file.
import { spawn } from "node:child_process";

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
