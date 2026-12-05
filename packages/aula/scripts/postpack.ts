// After `pnpm pack` / publish: restore the workspace package.json.
import { renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
renameSync(join(PACKAGE, "package.json.prepack"), join(PACKAGE, "package.json"));
