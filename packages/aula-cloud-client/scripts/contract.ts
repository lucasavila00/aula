// Writes src/generated/contract.ts, the types of the pages and the actions (a part of `prepare`). The Rust crate
// aula-cloud-contract gives the text, and the engine build keeps it in aula-engine. The module is here because it imports
// the parsers that Beff makes for this package.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CONTRACT = fileURLToPath(new URL("../src/generated/contract.ts", import.meta.url));

mkdirSync(dirname(CONTRACT), { recursive: true });
copyFileSync(fileURLToPath(import.meta.resolve("aula-engine/cloud-contract.txt")), CONTRACT);
