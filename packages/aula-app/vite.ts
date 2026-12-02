// The Vite configuration of the app's builds (packages/aula-web-node, packages/aula-web-pages):
// each build package's vite.config.ts calls `appBuild` with its folder and output.
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { AULA_VOICE_WEIGHTS, SERVER_WEIGHTS_PATH } from "@beff/aula-narration";
import { aulaVoiceFolder, aulaVoiceWeightFile, type FsCapability } from "@beff/aula-narration/node";
import { Capabilities } from "@beff/diy";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin, UserConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The entry chunks with a fixed name: the engine and the framework package, which the
 * workspace's bundles import by URL, and the build worker, which the page starts by URL. */
const FIXED = new Set(["aula", "aula-method", "build-worker"]);

/** The module id of aula-voice's weight file: the worker imports it with `?url`. */
const WEIGHTS_ID = "virtual:aula-voice.avw";

/** Where the page gets aula-voice's weight file:
 * - `site`: the build puts the file in the site (the Pages build). A page cannot fetch a GitHub
 *   release (it sends no CORS header), so the site serves its own copy.
 * - `server`: the page fetches it from the server that serves the page (`SERVER_WEIGHTS_PATH`:
 *   `aula web` serves it from the CLI's model cache). The build has no copy of the file, so the
 *   CLI's npm package has none. */
type Weights = "site" | "server";

/** aula-voice's weight file, for the worker (`import weights from "virtual:aula-voice.avw?url"`).
 * For `site`, the build gets the weight file as the CLI does (`aulaVoiceWeightFile`): it downloads
 * the pinned raw files once into aula's model cache, checks their SHA-256, makes the weight file
 * and checks its SHA-256. Vite serves that file and puts it in the build as an asset. For
 * `server`, the module is the server's path of the file. */
function aulaVoiceWeights(weights: Weights): Plugin {
  const models = join(homedir(), ".cache/aula/models");
  const file = join(aulaVoiceFolder(models), AULA_VOICE_WEIGHTS.path);
  const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync } });
  const served = `\0${WEIGHTS_ID}`;
  let ready: Promise<unknown> | undefined;
  return {
    name: "aula-voice-weights",
    config: () => (weights === "site" ? { server: { fs: { allow: [dirname(file)] } } } : {}),
    async resolveId(id) {
      if (id !== `${WEIGHTS_ID}?url`) return null;
      if (weights === "server") return served;
      ready ??= aulaVoiceWeightFile(capabilities, { fetch, models, downloading: () => undefined });
      await ready;
      return `${file}?url`;
    },
    load: (id) => (id === served ? `export default ${JSON.stringify(SERVER_WEIGHTS_PATH)};` : null),
  };
}

/** A build of the app from the package in `root` (its index.html and entry file) into
 * `outDir`. The engine and the framework package are entry chunks of their own,
 * `assets/aula.js` and `assets/aula-method.js`, so the workspace's bundles import the very
 * modules that the build worker runs (@beff/aula-bundle). The build worker is an entry chunk too,
 * `assets/build-worker.js`, not a Vite worker bundle: so it shares those modules with the
 * bundles, and the projects' code calls the engine that the worker loaded. One Tailwind CSS
 * build, from src/app.css. `weights` says where the page gets aula-voice's weight file. */
export function appBuild(options: { root: string; outDir: string; base: string; weights: Weights }): UserConfig {
  return {
    root: options.root,
    base: options.base,
    plugins: [tailwindcss(), aulaVoiceWeights(options.weights)],
    worker: { format: "es", plugins: () => [aulaVoiceWeights(options.weights)] },
    build: {
      outDir: options.outDir,
      emptyOutDir: true,
      target: "es2024",
      chunkSizeWarningLimit: 4096,
      rollupOptions: {
        input: {
          index: `${options.root}/index.html`,
          aula: here("../aula/src/index.ts"),
          "aula-method": here("../aula-method/src/index.ts"),
          "build-worker": here("src/build/build-worker.ts"),
        },
        preserveEntrySignatures: "exports-only",
        output: {
          entryFileNames: (chunk) => (FIXED.has(chunk.name) ? `assets/${chunk.name}.js` : "assets/[name]-[hash].js"),
        },
      },
    },
  };
}
