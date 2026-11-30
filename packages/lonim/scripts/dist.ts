// Completes dist/ after `tsc -p tsconfig.build.json` (`pnpm build`, run before packing): the
// engine component (jco output), which tsc does not emit.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
cpSync(join(PACKAGE, "src/generated"), join(PACKAGE, "dist/generated"), { recursive: true });
// The jco output imports the host module by its source name.
const engine = join(PACKAGE, "dist/generated/lonim.js");
writeFileSync(engine, readFileSync(engine, "utf8").replace('from "../host.ts"', 'from "../host.js"'));
