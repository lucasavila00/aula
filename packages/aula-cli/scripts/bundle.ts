// Bundles the CLI into packages/aula-cli/dist/ (`pnpm build`, run before packing), as beff
// bundles its CLI: package.json has the sources and the development dependencies, and the
// published manifest (package.publish.json, which `prepack` puts in place) has only the bundle,
// the files that it reads at run time and the dependencies of the bundle. esbuild bundles the
// entry points (the CLI, the worker process of the pool and its task modules) with the private
// workspace packages inlined, plus the public `@beff/aula` entry that user chapters remap to.
// Then it copies the files that the CLI reads at run time. dist/ mirrors this package (dist/src/
// has the code), so `PACKAGE` (src/package.ts) holds in both. Last, it removes the copies in
// dist/web/ of the other files of dist/ (scripts/share.ts), so the package ships each file one
// time.
//
// External (the dependencies of packages/aula-cli):
// - esbuild-wasm: it reads its esbuild.wasm next to its own module.
// - phonon-tts: the runtime of the Phonon voices (#934); the narrator reads its wasm file next to
//   its module.
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

import { shareCopies } from "./share.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");
const AULA = join(PACKAGE, "../aula/src");

rmSync(DIST, { recursive: true, force: true });
await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: [
    "src/cli.ts",
    // The worker process of the worker pool, and the task modules that its workers load: each
    // one next to the chunk of the module that names it.
    "src/pool-worker.ts",
    "src/render-task.ts",
    { in: join(PACKAGE, "../aula-voice/src/cue-task.ts"), out: "cue-task" },
    { in: join(AULA, "index.ts"), out: "aula" },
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

const copy = (from: string, to: string): void => {
  cpSync(join(PACKAGE, from), join(DIST, to), { recursive: true });
};
// The renderer component (jco output) reads its core wasm files next to the module.
for (const name of readdirSync(join(PACKAGE, "src/generated"))) {
  if (name.endsWith(".wasm")) copy(join("src/generated", name), join("src", name));
}
// The page of `aula site` and `aula web` (packages/aula-player's build, made by `pnpm build`).
copy("web/site", "web/site");
// The licenses of the third-party code and data in the engine and renderer components, as in
// @beff/aula (packages/aula/scripts/build.ts).
const ROOT = join(PACKAGE, "../..");
const LICENSES: Record<string, string> = {
  "aula-voice-g2p-NOTICE.txt": "crates/aula-voice-g2p/NOTICE",
  "espeak-ng-COPYING.txt": "crates/aula-voice-g2p/espeak/COPYING",
  "misaki-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-misaki",
  "spacy-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-spacy",
  "spacy-en_core_web_sm-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-en_core_web_sm",
  "fonts-OFL-NunitoSans.txt": "crates/aula-mobject/fonts/OFL.txt",
  "fonts-OFL-JetBrainsMono.txt": "crates/aula-mobject/fonts/OFL-JetBrainsMono.txt",
  "fonts-OFL-NotoSans.txt": "crates/aula-mobject/fonts/OFL-NotoSans.txt",
  // The runtime of the Phonon voices (#934): the web app has its JS and its WebAssembly.
  "phonon-tts-LICENSE-APACHE.txt": "packages/aula-voice/node_modules/phonon-tts/LICENSE-APACHE",
  "phonon-tts-LICENSE-MIT.txt": "packages/aula-voice/node_modules/phonon-tts/LICENSE-MIT",
  "phonon-tts-THIRD_PARTY_LICENSES.md": "packages/aula-voice/node_modules/phonon-tts/THIRD_PARTY_LICENSES.md",
};
for (const [name, from] of Object.entries(LICENSES)) {
  cpSync(join(ROOT, from), join(DIST, "licenses", name));
}

// Engine wasm / G2P for the public entries and the inlined core (load.ts URLs next to the chunk).
// The JS glue of the engine is inlined in the chunk, so it does not ship on its own.
const ENGINE_GENERATED = join(PACKAGE, "../aula-engine/src/generated");
for (const name of readdirSync(ENGINE_GENERATED)) {
  if (/\.(wasm|bin)$/.test(name)) cpSync(join(ENGINE_GENERATED, name), join(DIST, "src/generated", name));
}

// Each file one time: the page reads the engine's files from src/generated/.
shareCopies(DIST);

// The manifest of the published package (`prepack` puts it in place of package.json): the bundle
// and its runtime dependencies, with no development dependency and no private package.
const manifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof manifest !== "object" || manifest == null) throw new Error("package.json is not an object");
const field = (key: string): unknown => Reflect.get(manifest, key);
const published = {
  name: field("name"),
  version: field("version"),
  type: field("type"),
  description: field("description"),
  license: field("license"),
  keywords: field("keywords"),
  repository: field("repository"),
  bin: { aula: "dist/src/cli.js" },
  files: field("files"),
  engines: field("engines"),
  dependencies: field("dependencies"),
  publishConfig: { access: "public" },
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");
