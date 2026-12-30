// `pnpm --filter aula-engine build:types`: writes the declarations of this package into dist/. @beff/aula ships a copy of
// them (its scripts/build.ts), which it finds as `aula-engine/types`.
import { execFileSync } from "node:child_process";
import { cpSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));

rmSync(join(PACKAGE, "dist"), { recursive: true, force: true });
execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { cwd: PACKAGE, stdio: "inherit" });
// tsc does not copy the declarations that jco generates.
cpSync(join(PACKAGE, "src/generated"), join(PACKAGE, "dist/generated"), {
  recursive: true,
  filter: (from) => statSync(from).isDirectory() || from.endsWith(".d.ts"),
});
