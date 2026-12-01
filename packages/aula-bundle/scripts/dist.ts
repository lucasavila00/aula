// Completes dist/ after `tsc -p tsconfig.build.json` (`pnpm build`, run before packing): the
// Beff validators, which tsc does not emit. dist/ mirrors the package, so every relative path holds.
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
cpSync(join(PACKAGE, "generated"), join(PACKAGE, "dist", "generated"), { recursive: true });
