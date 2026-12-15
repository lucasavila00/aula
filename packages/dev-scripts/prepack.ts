// The `prepack` of each published package (`node ../dev-scripts/prepack.ts`, run in the package's
// folder): before `pnpm pack` / publish, replace package.json with the published manifest that the
// package's build wrote (package.publish.json: no development dependency, no script, no private
// package). `postpack.ts` puts the workspace package.json back.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PACKAGE = process.cwd();
copyFileSync(join(PACKAGE, "package.json"), join(PACKAGE, "package.json.prepack"));
const published = readFileSync(join(PACKAGE, "package.publish.json"), "utf8");
writeFileSync(join(PACKAGE, "package.json"), published);
