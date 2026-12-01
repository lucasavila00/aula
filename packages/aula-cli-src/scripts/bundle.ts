// Bundles the CLI into packages/aula-cli/dist/ (`pnpm build`, run before packing), as beff
// bundles its CLI: this private package has the sources and the development dependencies, and
// packages/aula-cli (the published @beff/aula-cli) has only the bundle, the files that it reads
// at run time and the dependencies of the bundle. esbuild bundles the two entry points (the CLI and
// the render process) with the workspace packages (@beff/aula-narration, @beff/aula-bundle, @beff/aula-project) and the
// npm packages that bundle well. Then it copies the files that the CLI reads at run time. dist/
// mirrors this package (dist/src/ has the code), so `PACKAGE` (src/package.ts) holds in both.
//
// External (the dependencies of packages/aula-cli):
// - @beff/aula: the chapters of the user import the same engine as the CLI.
// - esbuild-wasm: it reads its esbuild.wasm next to its own module.
// - onnxruntime-node: native binaries.
import { cpSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "../aula-cli/dist");

rmSync(DIST, { recursive: true, force: true });
await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: ["src/cli.ts", "src/render-child.ts"],
  outdir: join(DIST, "src"),
  bundle: true,
  // The lazy imports (inference, the web server) stay in their own files.
  splitting: true,
  format: "esm",
  platform: "node",
  target: "node24",
  external: ["@beff/aula", "esbuild-wasm", "onnxruntime-node"],
  logLevel: "warning",
});
await esbuild.stop();

const copy = (from: string, to = from): void => {
  cpSync(join(PACKAGE, from), join(DIST, to), { recursive: true });
};
// The renderer component (jco output) reads its core wasm files next to the module.
for (const name of readdirSync(join(PACKAGE, "src/generated"))) {
  if (name.endsWith(".wasm")) copy(join("src/generated", name), join("src", name));
}
// The web app (packages/aula-web-node's build, made by `pnpm build`).
copy("web/app");
// The MLX runner of the narration: a uv project, without its local environment.
for (const name of [".python-version", "pyproject.toml", "uv.lock", "kokoro_mlx.py"]) {
  copy(join("narration", name));
}
