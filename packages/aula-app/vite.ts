// The Vite configuration of the app's builds (packages/aula-web-node, packages/aula-web-pages):
// each build package's vite.config.ts calls `appBuild` with its folder and output.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { TINY_VOCA_FILES, TINY_VOCA_REVISION, tinyVocaUrl } from "@beff/aula-narration";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin, UserConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The entry chunks with a fixed name: the engine and the framework package, which the
 * workspace's bundles import by URL, and the build worker, which the page starts by URL. */
const FIXED = new Set(["aula", "aula-method", "build-worker"]);

/** The module id of tiny-voca's weight file: the worker imports it with `?url`. */
const WEIGHTS_ID = "virtual:aula-tiny-voca.avw";

/** The SHA-256 of `bytes`, in hexadecimal. */
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** tiny-voca's weight file, served by the site (`import weights from "virtual:aula-tiny-voca.avw?url"`).
 * The pinned file is a release of aula-voice, and a page cannot fetch a GitHub release (it sends
 * no CORS header). So the build downloads it once into aula's model cache (the folder of the
 * CLI's copy), checks its SHA-256, and Vite serves it and puts it in the build as an asset. */
function tinyVocaWeights(): Plugin {
  const { weights } = TINY_VOCA_FILES;
  const file = join(homedir(), ".cache/aula/models/tiny-voca", TINY_VOCA_REVISION, weights.path);
  let ready: Promise<void> | undefined;
  const download = async (): Promise<void> => {
    if (existsSync(file) && sha256(await readFile(file)) === weights.sha256) return;
    const response = await fetch(tinyVocaUrl(weights));
    if (!response.ok) throw new Error(`${tinyVocaUrl(weights)}: HTTP ${String(response.status)}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (sha256(bytes) !== weights.sha256) throw new Error(`${tinyVocaUrl(weights)} has the wrong SHA-256`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.part`, bytes);
    await rename(`${file}.part`, file);
  };
  return {
    name: "aula-tiny-voca-weights",
    config: () => ({ server: { fs: { allow: [dirname(file)] } } }),
    async resolveId(id) {
      if (id !== `${WEIGHTS_ID}?url`) return null;
      ready ??= download();
      await ready;
      return `${file}?url`;
    },
  };
}

/** A build of the app from the package in `root` (its index.html and entry file) into
 * `outDir`. The engine and the framework package are entry chunks of their own,
 * `assets/aula.js` and `assets/aula-method.js`, so the workspace's bundles import the very
 * modules that the build worker runs (@beff/aula-bundle). The build worker is an entry chunk too,
 * `assets/build-worker.js`, not a Vite worker bundle: so it shares those modules with the
 * bundles, and the projects' code calls the engine that the worker loaded. One Tailwind CSS
 * build, from src/app.css. */
export function appBuild(options: { root: string; outDir: string; base: string }): UserConfig {
  return {
    root: options.root,
    base: options.base,
    plugins: [tailwindcss(), tinyVocaWeights()],
    worker: { format: "es", plugins: () => [tinyVocaWeights()] },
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
