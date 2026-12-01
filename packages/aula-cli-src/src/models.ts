// The model files of the narrators in the CLI: each is downloaded on first use into the models
// folder (~/.cache/aula/models), and kept there.

import { createHash } from "node:crypto";
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { fault } from "@beff/aula/errors";

import type { FsCapability, LogCapability } from "./capabilities.ts";
import { exists } from "./project.ts";

/** The part of `fetch` that the download uses. */
export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

/** The SHA-256 of `bytes`, in hexadecimal. */
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** The bytes of the file at `url`, kept at `destination`: downloaded on first use. `model` names
 * the model in the line that the download prints. With `hash`, a kept file with another SHA-256
 * is downloaded again, and a download with another SHA-256 is an error. */
export async function download(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  { destination, url, hash, model }: { destination: string; url: string; hash: string | null; model: string },
): Promise<Uint8Array> {
  if (exists(capabilities, destination)) {
    const kept = new Uint8Array(await capabilities.fs.readFile(destination));
    if (hash === null || sha256(kept) === hash) return kept;
  }
  capabilities.log.err(`Downloading ${path.basename(destination)} of ${model}`);
  const response = await fetch(url, { headers: { "User-Agent": "aula" } });
  if (!response.ok) throw new Error(`Cannot download ${url}: HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const expected = Number(response.headers.get("Content-Length") ?? 0);
  if (expected && bytes.byteLength !== expected) throw new Error(`Incomplete download of ${url}; run again to retry`);
  if (hash !== null && sha256(bytes) !== hash) {
    fault(`the download of ${url} has the wrong SHA-256`, "run the command again; if it fails again, report it");
  }
  await capabilities.fs.mkdir(path.dirname(destination), { recursive: true });
  await capabilities.fs.writeFile(`${destination}.part`, bytes);
  await capabilities.fs.rename(`${destination}.part`, destination);
  return bytes;
}
