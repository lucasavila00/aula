// The Vite configuration of the web app of aula-cloud (ADR 35): the app bundle with the same
// React Compiler plugin as the player (aula-engine/web), the one Tailwind build of the repository
// (generated/app.css of aula-ui, #2156), which the build copies, and the license texts of the
// packages that the app inlines. The build writes app-<hash>.js and app-<hash>.css at the root of
// dist/app/, and Vite's manifest, which gives their names to the image of the server. The git views are Cloudflare's Kumo (`src/kumo/`), which
// is not compiled. It writes in the version of aula as AULA_CLOUD_VERSION, for the bug
// report of the error screen (src/main.tsx).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { inlinedPackages } from "aula-engine/npm-licenses";
import { nameFiles, reactCompiler } from "aula-engine/web";
import { defineConfig, type Plugin } from "vite";

const PACKAGE = fileURLToPath(new URL(".", import.meta.url));
const aula: unknown = JSON.parse(readFileSync(join(PACKAGE, "../aula/package.json"), "utf8"));
const version: unknown = Reflect.get(Object(aula), "version");
if (typeof version !== "string") throw new Error("the package.json of @beff/aula has no version");

/** The license of each package that the app inlines (`inlinedPackages`), in a file of dist/licenses/. */
function licenses(): Plugin {
  return {
    name: "aula-cloud-client-licenses",
    apply: "build",
    generateBundle(_, bundle) {
      const inputs = Object.values(bundle).flatMap((file) => (file.type === "chunk" ? file.moduleIds : []));
      const out = join(PACKAGE, "dist/licenses");
      mkdirSync(out, { recursive: true });
      // The id of a module is an absolute path.
      for (const { name, license } of inlinedPackages("/", inputs)) {
        writeFileSync(join(out, `${name.replace(/^@/, "").replace("/", "-")}-LICENSE.txt`), license);
      }
    },
  };
}

/** Copies the one Tailwind build of the repository (aula-ui) as app-<hash>.css. The manifest names it by its
 * `originalFileName`. */
function stylesheet(): Plugin {
  return {
    name: "aula-cloud-client-stylesheet",
    apply: "build",
    generateBundle() {
      const source = readFileSync(fileURLToPath(new URL("../aula-ui/generated/app.css", import.meta.url)));
      this.emitFile({ type: "asset", name: "app.css", originalFileName: "app.css", source });
    },
  };
}

/** Gives each file the hash of its content in its name (ADR 44), and the manifest the names. */
function names(): Plugin {
  return {
    name: "aula-cloud-client-names",
    apply: "build",
    async writeBundle(output) {
      if (output.dir == null) this.error("the build has no output folder");
      await nameFiles(output.dir, [join(output.dir, ".vite/manifest.json")], new Map());
    },
  };
}

export default defineConfig({
  root: PACKAGE,
  base: "./",
  plugins: [reactCompiler(), stylesheet(), licenses(), names()],
  define: { AULA_CLOUD_VERSION: JSON.stringify(version) },
  oxc: { jsx: { runtime: "automatic", importSource: "react" } },
  build: {
    outDir: join(PACKAGE, "dist/app"),
    emptyOutDir: true,
    target: "es2024",
    minify: true,
    manifest: true,
    rollupOptions: {
      input: { app: resolve(PACKAGE, "src/main.tsx") },
      output: {
        entryFileNames: "[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "[name]-[hash][extname]",
      },
    },
  },
});
