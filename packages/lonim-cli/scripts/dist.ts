// Completes dist/ after `tsc -p tsconfig.build.json` (`pnpm build`, run before packing): the
// files that tsc does not emit. dist/ mirrors the package, so every relative path holds.
import { cpSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

const copy = (from: string): void => {
  cpSync(join(PACKAGE, from), join(DIST, from), { recursive: true });
};

// The Beff validators, the renderer component (jco output) and the web app
// (packages/lonim-web-node's build, made by `pnpm build`).
copy("generated");
copy("src/generated");
copy("web/app");
// The narration script: a uv project, without its local environment.
for (const name of [".python-version", "pyproject.toml", "uv.lock", "narrate.py", "align.py", "timing.py"]) {
  copy(join("narration", name));
}
