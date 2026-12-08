// Bundles the CLI into packages/aula-cli/dist/ (`pnpm build`, run before packing), as beff
// bundles its CLI: this private package has the sources and the development dependencies, and
// packages/aula-cli (the published @beff/aula-cli) has only the bundle, the files that it reads
// at run time and the dependencies of the bundle. esbuild bundles the entry points (the CLI, the
// the worker process of the pool and its task modules) with the workspace packages and @beff/aula-core inlined, plus the public
// `@beff/aula` entry that user chapters remap to. Then it copies the files that the CLI reads
// at run time. dist/ mirrors this package (dist/src/ has the code), so `PACKAGE` (src/package.ts)
// holds in both. Last, it removes the copies in dist/web/ of the other files of dist/
// (scripts/share.ts), so the package ships each file one time.
//
// External (the dependencies of packages/aula-cli):
// - esbuild-wasm: it reads its esbuild.wasm next to its own module.
// - phonon-tts: the runtime of the Phonon voices (#934); the narrator reads its wasm file next to
//   its module.
import { cpSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

import { shareCopies } from "./share.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "../aula-cli/dist");
const AULA = join(PACKAGE, "../aula/src");

rmSync(DIST, { recursive: true, force: true });
await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: [
    "src/cli.ts",
    // The worker process of the worker pool, and the task modules that its workers load: each
    // one next to the chunk of the module that names it.
    "src/pool-worker.ts",
    "src/check-task.ts",
    "src/render-task.ts",
    { in: join(PACKAGE, "../aula-narration/src/cue-task.ts"), out: "cue-task" },
    { in: join(AULA, "index.ts"), out: "aula" },
    { in: join(PACKAGE, "src/aula-resolve-hook.ts"), out: "aula-resolve-hook" },
  ],
  outdir: join(DIST, "src"),
  bundle: true,
  // The lazy imports (inference, the web server) stay in their own files; public entries share
  // one engine chunk with the CLI.
  splitting: true,
  format: "esm",
  platform: "node",
  target: "node24",
  external: ["esbuild-wasm", "phonon-tts"],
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
// The site page (packages/aula-web-pages's build, made by `pnpm build`).
copy("web/site");
// The licenses of the third-party code and data in the engine and renderer components, as in
// @beff/aula (packages/aula/scripts/build.ts).
const ROOT = join(PACKAGE, "../..");
const LICENSES: Record<string, string> = {
  "aula-g2p-NOTICE.txt": "crates/aula-g2p/NOTICE",
  "espeak-ng-COPYING.txt": "crates/aula-g2p/espeak/COPYING",
  "fonts-OFL-NunitoSans.txt": "crates/aula-core/fonts/OFL.txt",
  "fonts-OFL-JetBrainsMono.txt": "crates/aula-core/fonts/OFL-JetBrainsMono.txt",
  "fonts-OFL-NotoSans.txt": "crates/aula-core/fonts/OFL-NotoSans.txt",
  // The runtime of the Phonon voices (#934): the web app has its JS and its WebAssembly.
  "phonon-tts-LICENSE-APACHE.txt": "packages/aula-narration/node_modules/phonon-tts/LICENSE-APACHE",
  "phonon-tts-LICENSE-MIT.txt": "packages/aula-narration/node_modules/phonon-tts/LICENSE-MIT",
  "phonon-tts-THIRD_PARTY_LICENSES.md": "packages/aula-narration/node_modules/phonon-tts/THIRD_PARTY_LICENSES.md",
};
for (const [name, from] of Object.entries(LICENSES)) {
  cpSync(join(ROOT, from), join(DIST, "licenses", name));
}

// Engine wasm / G2P for the public entries and the inlined core (load.ts URLs next to the chunk).
cpSync(join(PACKAGE, "../aula-core/src/generated"), join(DIST, "src/generated"), { recursive: true });

// Each file one time: the web app and the site page read the engine's files from src/generated/,
// and the site page reads the files that it has in common with the web app from web/app/.
shareCopies(DIST);
