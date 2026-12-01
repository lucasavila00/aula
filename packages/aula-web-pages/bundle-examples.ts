// Makes the project zip of each example of the Pages build (src/examples.ts) with `aula bundle`,
// into public/examples/, which Vite copies into the build. `pnpm build` runs it first.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { EXAMPLES, exampleZip } from "./src/examples.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const cli = fileURLToPath(new URL("../aula-cli/src/cli.ts", import.meta.url));
const out = (path: string): string => fileURLToPath(new URL(`public/${path}`, import.meta.url));

rmSync(out("examples"), { recursive: true, force: true });
for (const { slug } of EXAMPLES) {
  execFileSync(process.execPath, [cli, "bundle", slug, out(exampleZip(slug))], { cwd: root, stdio: "inherit" });
}
