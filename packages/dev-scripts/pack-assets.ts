// `node packages/dev-scripts/pack-assets.ts <package folder> <out folder>`: packs an npm package of
// hosted files (packages/assets/<name>/) into <out folder>, and prints the path of the tarball.
// The folder has the package.json and files.json, the host and the files of the package (written
// from the catalog of crates/aula-site, whose test checks it). This downloads each file from the
// host, checks its size and SHA-256, puts it at `<sha256>/<name>` beside the package.json in a
// temporary folder, and runs `npm pack` there. publish.yml runs it for a version that is not yet
// on npm. It uses only `node:` modules: the job has no `pnpm install`.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

interface Listed {
  name: string;
  sha256: string;
  bytes: number;
}

/** The field `key` of the JSON value `value`. */
const fieldOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value != null ? Reflect.get(value, key) : undefined;

/** The text of the field `key` of `value`: an error when it is not text. */
function textOf(value: unknown, key: string): string {
  const field = fieldOf(value, key);
  if (typeof field !== "string") throw new Error(`"${key}" is not text`);
  return field;
}

/** A file of files.json. */
function listed(value: unknown): Listed {
  const bytes = fieldOf(value, "bytes");
  if (typeof bytes !== "number") throw new Error(`"bytes" is not a number`);
  return { name: textOf(value, "name"), sha256: textOf(value, "sha256"), bytes };
}

const [folder, out] = process.argv.slice(2);
if (folder == null || out == null) {
  console.error("usage: pack-assets.ts <package folder> <out folder>");
  process.exit(2);
}
const manifest: unknown = JSON.parse(readFileSync(path.join(folder, "files.json"), "utf8"));
const host = textOf(manifest, "host");
const all = fieldOf(manifest, "files");
if (!Array.isArray(all)) throw new Error(`"files" is not a list`);
const files = all.map((file: unknown) => listed(file));

using staging = mkdtempDisposableSync(path.join(tmpdir(), "aula-assets-"));
copyFileSync(path.join(folder, "package.json"), path.join(staging.path, "package.json"));
for (const file of files) {
  const url = `${host}${file.sha256}/${file.name}`;
  const response = await fetch(url, { headers: { "User-Agent": "aula", "Accept-Encoding": "identity" } });
  if (!response.ok) throw new Error(`cannot download ${url}: HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length !== file.bytes || sha256 !== file.sha256)
    throw new Error(`${url} has ${String(bytes.length)} bytes and the SHA-256 ${sha256}, not the pinned file`);
  mkdirSync(path.join(staging.path, file.sha256), { recursive: true });
  writeFileSync(path.join(staging.path, file.sha256, file.name), bytes);
  console.error(`${file.sha256}/${file.name}: ${String(bytes.length)} bytes`);
}
mkdirSync(out, { recursive: true });
const packed: unknown = JSON.parse(
  execFileSync("npm", ["pack", "--json", "--pack-destination", path.resolve(out)], {
    cwd: staging.path,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }),
);
if (!Array.isArray(packed)) throw new Error("npm pack made no tarball");
const first: unknown = packed[0];
console.log(path.join(path.resolve(out), textOf(first, "filename")));
