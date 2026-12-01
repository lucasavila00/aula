// `pnpm phonemizer-tables`: writes packages/dizione/phonemizer.gguf, the part of tiny-voca's
// GGUF file that dizione reads (packages/dizione/tables.ts). It downloads the pinned source,
// checks its SHA-256, extracts the file, and prints its SHA-256 for PHONEMIZER_SHA256.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { phonemizerTables, SOURCE } from "dizione/tables";

const OUT = fileURLToPath(new URL("../dizione/phonemizer.gguf", import.meta.url));

const response = await fetch(SOURCE.url);
if (!response.ok) throw new Error(`${SOURCE.url}: HTTP ${String(response.status)}`);
const source = await response.arrayBuffer();
const sha256 = (bytes: ArrayBuffer | Uint8Array): string =>
  createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
if (sha256(source) !== SOURCE.sha256)
  throw new Error(`${SOURCE.url}: SHA-256 ${sha256(source)}, expected ${SOURCE.sha256}`);
const tables = phonemizerTables(source);
writeFileSync(OUT, tables);
console.log(`${OUT}: ${String(tables.byteLength)} bytes, SHA-256 ${sha256(tables)}`);
