// The `postpack` of each published package (`node ../dev-scripts/postpack.ts`, run in the package's
// folder): after `pnpm pack` / publish, restore the workspace package.json that `prepack.ts` saved.
import { renameSync } from "node:fs";
import { join } from "node:path";

const PACKAGE = process.cwd();
renameSync(join(PACKAGE, "package.json.prepack"), join(PACKAGE, "package.json"));
