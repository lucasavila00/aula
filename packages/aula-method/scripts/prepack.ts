// Before `pnpm pack` / publish: replace package.json with the publish view (no aula-engine, no scripts).
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
copyFileSync(join(PACKAGE, "package.json"), join(PACKAGE, "package.json.prepack"));
const published = readFileSync(join(PACKAGE, "package.publish.json"), "utf8");
writeFileSync(join(PACKAGE, "package.json"), published);
