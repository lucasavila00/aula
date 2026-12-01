// Completes dist/ after `tsc -p tsconfig.build.json` (`pnpm build`, run before packing): the
// engine component (jco output: its `instantiate` function and its core wasm files), which tsc
// does not emit. src/load.ts finds the wasm files next to it, in dist/generated.
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
cpSync(join(PACKAGE, "src/generated"), join(PACKAGE, "dist/generated"), { recursive: true });
