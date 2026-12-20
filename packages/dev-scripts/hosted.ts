// `node packages/dev-scripts/hosted.ts <command>`: the tools of aula's host and of its manifest,
// crates/aula-site/hosted.tsv (docs/adr/38-asset-host.md). The origin of the host comes from the engine
// (`hosted-origin`). No command prints a key or a token, and none deletes or overwrites an object.
//
// | Command  | What it does |
// | -------- | ------------ |
// | `fetch`  | Gets each row whose source is a URL or a file of this repository into the asset cache (`<sha256>/<name>`), and checks its size and SHA-256. |
// | `public` | Gets each row from the public host, and checks its status, its size, its SHA-256, its `Content-Type`, and the `Cache-Control` of a row of the role `engine`. It uses no key. `hosted.yml` runs it. |
// | `check`  | Lists the bucket read-only with the rclone remote `r2-assets:aula-assets`, and fails on an object with no row, a row with no object, or another size. |
// | `upload` | Uploads each row that the bucket does not have, from the asset cache, after a check of its size and SHA-256, with its `type` and an immutable `Cache-Control`. rclone's `--immutable` refuses to change an object. Then it checks the bucket again. |
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { nodeEngine } from "@beff/aula/node";
import { getEngine } from "aula-engine";
import { assetCache } from "aula-voice/node";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const MANIFEST = path.join(ROOT, "crates/aula-site/hosted.tsv");
const BUCKET = "r2-assets:aula-assets";
const IMMUTABLE = "public, max-age=31536000, immutable";

/** A row of the manifest. */
interface HostedRow {
  readonly key: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly type: string;
  readonly license: string;
  readonly source: string;
  readonly role: string;
}

/** The rows of the manifest. */
function hostedRows(): HostedRow[] {
  return readFileSync(MANIFEST, "utf8")
    .split("\n")
    .slice(1)
    .filter((line) => line !== "")
    .map((line) => {
      const [key = "", sha256 = "", bytes = "", type = "", license = "", source = "", role = ""] = line.split("\t");
      return { key, sha256, bytes: Number(bytes), type, license, source, role };
    });
}

const name = (row: HostedRow): string => row.key.slice(row.key.lastIndexOf("/") + 1);
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** What is wrong with `bytes` as the bytes of `row`, or null. */
const wrongBytes = (row: HostedRow, bytes: Uint8Array): string | null | undefined =>
  bytes.length !== row.bytes
    ? `${String(bytes.length)} bytes, not ${String(row.bytes)}`
    : sha(bytes) !== row.sha256
      ? `the SHA-256 ${sha(bytes)}`
      : null;

/** The objects of the bucket and their sizes, listed read-only. */
function bucketObjects(): Map<string, number> {
  const listed = spawnSync("rclone", ["lsf", "-R", "--files-only", "--format", "ps", "--separator", "\t", BUCKET], {
    encoding: "utf8",
    maxBuffer: 1 << 26,
  });
  if (listed.status !== 0) throw new Error(`rclone lsf of ${BUCKET} failed: ${listed.stderr}`);
  return new Map(
    listed.stdout
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const [key = "", bytes = ""] = line.split("\t");
        return [key, Number(bytes)];
      }),
  );
}

/** The lines of what differs between the bucket and the manifest. */
function bucketDrift(rows: readonly HostedRow[]): string[] {
  const objects = bucketObjects();
  const lines: string[] = [];
  const keys = new Set(rows.map((row) => row.key));
  for (const [key, bytes] of objects) {
    if (!keys.has(key)) lines.push(`${key} (${String(bytes)} bytes) is in the bucket and has no row`);
  }
  for (const row of rows) {
    const bytes = objects.get(row.key);
    if (bytes == null) lines.push(`${row.key} has a row and is not in the bucket`);
    else if (bytes !== row.bytes)
      lines.push(`${row.key} has ${String(bytes)} bytes in the bucket, not ${String(row.bytes)}`);
  }
  return lines;
}

/** The bytes of the source of `row`: a URL, or a file of this repository (`repo:<path>`). Null
 * for a recipe. */
async function sourceBytes(row: HostedRow): Promise<Uint8Array | null | undefined> {
  if (row.source.startsWith("repo:")) return readFileSync(path.join(ROOT, row.source.slice("repo:".length)));
  if (!row.source.startsWith("https://")) return null;
  const answer = await fetch(row.source);
  if (!answer.ok) throw new Error(`${row.source} gave ${String(answer.status)}`);
  return new Uint8Array(await answer.arrayBuffer());
}

const cache = assetCache(process.env, os.homedir());
const cached = (row: HostedRow): string => path.join(cache, row.sha256, name(row));
const rows = hostedRows();
const failures: string[] = [];
const command = process.argv[2];

if (command === "fetch") {
  for (const row of rows) {
    if (existsSync(cached(row))) continue;
    const bytes = await sourceBytes(row);
    if (bytes == null) continue;
    const wrong = wrongBytes(row, bytes);
    if (wrong != null) {
      failures.push(`${row.key}: its source ${row.source} has ${wrong}`);
      continue;
    }
    mkdirSync(path.dirname(cached(row)), { recursive: true });
    writeFileSync(cached(row), bytes);
  }
} else if (command === "public") {
  const origin = getEngine(await nodeEngine()).site.hostedOrigin();
  for (const row of rows) {
    const url = `${origin}/${row.key}`;
    const answer = await fetch(url);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    const wrong = answer.ok ? wrongBytes(row, bytes) : `the status ${String(answer.status)}`;
    if (wrong != null) failures.push(`${url}: ${wrong}`);
    if (answer.headers.get("content-type") !== row.type)
      failures.push(`${url}: the Content-Type ${String(answer.headers.get("content-type"))}, not ${row.type}`);
    if (row.role === "engine" && answer.headers.get("cache-control") !== IMMUTABLE)
      failures.push(`${url}: the Cache-Control ${String(answer.headers.get("cache-control"))}, not ${IMMUTABLE}`);
  }
} else if (command === "check") {
  failures.push(...bucketDrift(rows));
} else if (command === "upload") {
  const objects = bucketObjects();
  for (const row of rows) {
    if (objects.has(row.key)) continue;
    if (!existsSync(cached(row))) {
      failures.push(`${row.key}: the asset cache has no ${row.sha256}/${name(row)}`);
      continue;
    }
    const wrong = wrongBytes(row, readFileSync(cached(row)));
    if (wrong != null) {
      failures.push(`${row.key}: the file of the asset cache has ${wrong}`);
      continue;
    }
    const sent = spawnSync(
      "rclone",
      [
        "copyto",
        "--immutable",
        "--header-upload",
        `Content-Type: ${row.type}`,
        "--header-upload",
        `Cache-Control: ${IMMUTABLE}`,
        cached(row),
        `${BUCKET}/${row.key}`,
      ],
      { stdio: "inherit" },
    );
    if (sent.status !== 0) failures.push(`${row.key}: rclone copyto failed`);
    else console.log(`uploaded ${row.key}`);
  }
  failures.push(...bucketDrift(rows));
} else {
  throw new Error("usage: node packages/dev-scripts/hosted.ts fetch|public|check|upload");
}

for (const line of failures) console.error(line);
if (failures.length > 0) process.exit(1);
console.log(`${String(rows.length)} rows: no difference`);
