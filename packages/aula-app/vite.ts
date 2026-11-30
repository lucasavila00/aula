// The Vite configuration of the app's builds (packages/aula-web-node, packages/aula-web-pages):
// each build package's vite.config.ts calls `appBuild` with its folder and output.
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import type { UserConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** A build of the app from the package in `root` (its index.html and entry file) into
 * `outDir`. The engine and the framework package are entry chunks of their own,
 * `assets/aula.js` and `assets/aula-method.js`, so the workspace's bundles import the very
 * modules the page runs (@beff/aula-cli's src/bundle.ts). Its `node:util` import resolves
 * to the browser's getCallSites (src/build/callsites.ts). One Tailwind CSS build, from
 * src/app.css. */
export function appBuild(options: { root: string; outDir: string; base: string }): UserConfig {
  return {
    root: options.root,
    base: options.base,
    plugins: [tailwindcss()],
    resolve: { alias: { "node:util": here("src/build/callsites.ts") } },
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
        },
        preserveEntrySignatures: "exports-only",
        output: {
          entryFileNames: (chunk) =>
            chunk.name === "aula" || chunk.name === "aula-method"
              ? `assets/${chunk.name}.js`
              : "assets/[name]-[hash].js",
        },
      },
    },
  };
}
