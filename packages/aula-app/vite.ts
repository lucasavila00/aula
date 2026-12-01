// The Vite configuration of the app's builds (packages/aula-web-node, packages/aula-web-pages):
// each build package's vite.config.ts calls `appBuild` with its folder and output.
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import type { UserConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The entry chunks with a fixed name: the engine and the framework package, which the
 * workspace's bundles import by URL, and the build worker, which the page starts by URL. */
const FIXED = new Set(["aula", "aula-method", "build-worker"]);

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
    plugins: [tailwindcss()],
    worker: { format: "es" },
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
