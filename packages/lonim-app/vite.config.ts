import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// Two builds of one app (lonim#1):
// - `vite build` (the Node build): index.html and src/main.ts, into @beff/lonim-cli, which
//   serves it (`lonim web`) and ships it in its npm package.
// - `vite build --mode pages` (the GitHub Pages build): pages/index.html and src/pages.ts, into
//   dist-pages/. The engine is its own entry chunk, `assets/lonim.js`, so the scene bundles
//   import the very module the page runs (bundle.ts). Its `node:util` import resolves to the
//   browser's getCallSites (src/pages/callsites.ts).
export default defineConfig(({ mode }) =>
  mode === "pages"
    ? {
        root: here("pages"),
        base: "./",
        resolve: { alias: { "node:util": here("src/pages/callsites.ts") } },
        worker: { format: "es" },
        build: {
          outDir: here("dist-pages"),
          emptyOutDir: true,
          target: "es2024",
          rollupOptions: {
            input: { index: here("pages/index.html"), lonim: here("../lonim/src/index.ts") },
            preserveEntrySignatures: "exports-only",
            output: {
              entryFileNames: (chunk) => (chunk.name === "lonim" ? "assets/lonim.js" : "assets/[name]-[hash].js"),
            },
          },
        },
      }
    : {
        build: {
          outDir: "../lonim-cli/web/app",
          emptyOutDir: true,
        },
      },
);
