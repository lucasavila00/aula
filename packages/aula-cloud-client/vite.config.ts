// The Vite configuration of the web app of aula-cloud (ADR 35): the app bundle with the same
// React Compiler plugin as the player (aula-engine/web), the one Tailwind build of the repository
// (generated/app.css of aula-ui, #2156), which the build copies, and the license texts of the
// packages that the app inlines. The build writes app-<hash>.js and app-<hash>.css at the root of
// dist/app/, and Vite's manifest, which gives their names to the build of the Worker. The git views are Cloudflare's Kumo (`src/kumo/`), which
// is not compiled. It writes in the version of @beff/aula-cloud as AULA_CLOUD_VERSION, for the bug
// report of the error screen (src/main.tsx).
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { nameFiles, reactCompiler } from "aula-engine/web";
import { defineConfig, type Plugin } from "vite";

const PACKAGE = fileURLToPath(new URL(".", import.meta.url));
const cloudManifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "../aula-cloud/package.json"), "utf8"));
const cloudVersion: unknown = Reflect.get(Object(cloudManifest), "version");
if (typeof cloudVersion !== "string") throw new Error("the package.json of @beff/aula-cloud has no version");

/** The license file of each package that the app inlines: its file in the package's folder, and
 * its name in dist/licenses/ (packages with the same text share one file). A package with no
 * license file gets a note of its license field; a package with neither stops the build. */
function licenses(): Plugin {
  let inlined = new Map<string, string>();
  return {
    name: "aula-cloud-client-licenses",
    apply: "build",
    generateBundle(_, bundle) {
      inlined = new Map();
      for (const file of Object.values(bundle)) {
        if (file.type !== "chunk") continue;
        for (const input of file.moduleIds) {
          const match = /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(input);
          if (match?.[1] != null && match[2] != null) inlined.set(match[2], join(match[1], match[2]));
        }
      }
    },
    closeBundle() {
      if (inlined.size === 0) return;
      const out = join(PACKAGE, "dist/licenses");
      mkdirSync(out, { recursive: true });
      for (const [name, folder] of inlined) {
        const file = readdirSync(folder).find((one) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(one));
        const target = join(out, `${name.replace(/^@/, "").replace("/", "-")}-LICENSE.txt`);
        if (file != null) {
          cpSync(join(folder, file), target);
          continue;
        }
        const manifest: unknown = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
        const license: unknown = Reflect.get(Object(manifest), "license");
        if (typeof license !== "string")
          throw new Error(`the client inlines ${name}, which has no license file or field`);
        writeFileSync(
          target,
          `${name} ${String(Reflect.get(Object(manifest), "version"))}: ${license} (the package has no license file)\n`,
        );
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
  define: { AULA_CLOUD_VERSION: JSON.stringify(cloudVersion) },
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
