import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// Two builds of one app (lonim#1), which differ only in their entry file:
// - `vite build` (the Node build): node/index.html and src/main.ts, into @beff/lonim-cli, which
//   serves it (`lonim web`) and ships it in its npm package.
// - `vite build --mode pages` (the GitHub Pages build): pages/index.html and src/pages.ts, into
//   dist-pages/.
// The engine is its own entry chunk, `assets/lonim.js`, so the workspace's bundles import the
// very module the page runs (src/build/bundle.ts). Its `node:util` import resolves to the
// browser's getCallSites (src/build/callsites.ts).
export default defineConfig(({ mode }) => {
  const pages = mode === "pages";
  const root = here(pages ? "pages" : "node");
  return {
    root,
    base: pages ? "./" : "/",
    resolve: { alias: { "node:util": here("src/build/callsites.ts") } },
    worker: { format: "es" },
    build: {
      outDir: pages ? here("dist-pages") : here("../lonim-cli/web/app"),
      emptyOutDir: true,
      target: "es2024",
      rollupOptions: {
        input: { index: `${root}/index.html`, lonim: here("../lonim/src/index.ts") },
        preserveEntrySignatures: "exports-only",
        output: {
          entryFileNames: (chunk) => (chunk.name === "lonim" ? "assets/lonim.js" : "assets/[name]-[hash].js"),
        },
      },
    },
  };
});
