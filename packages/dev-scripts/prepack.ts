// The `prepack` of each published package (`node ../dev-scripts/prepack.ts`, run in the package's
// folder): before `pnpm pack` / publish, replace package.json with the published manifest that the
// package's build wrote (package.publish.json: no development dependency, no script, no private
// package), and put the repository's LICENSE (the MIT text of aula's own code) at the root of the
// package. pnpm copies the workspace's LICENSE only into a package with no file named like a
// license, and dist/licenses/ has such files. `postpack.ts` undoes both.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PACKAGE = process.cwd();
copyFileSync(join(PACKAGE, "package.json"), join(PACKAGE, "package.json.prepack"));
const published = readFileSync(join(PACKAGE, "package.publish.json"), "utf8");
writeFileSync(join(PACKAGE, "package.json"), published);
copyFileSync(join(PACKAGE, "../../LICENSE"), join(PACKAGE, "LICENSE"));
