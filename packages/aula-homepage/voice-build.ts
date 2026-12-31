// The build of the page of the voice (src/main-voice.tsx): the script of the page, the files of @beff/aula-voice that it loads, and
// the licenses of the code in them.
import { copyFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { BROWSER_TARGETS } from "aula-ui/browsers";
import { nameFiles, reactCompiler } from "aula-ui/web-build";
import { build, type Rolldown } from "vite";

/** Writes the files of the page into `folder`, and gives the path of its script from there. */
export async function buildVoicePage(folder: string): Promise<string> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a build with one output and no watch gives this type
  const { output } = (await build({
    root: import.meta.dirname,
    configFile: false,
    // Kumo writes "use client" in each file, and the bundler warns of each one.
    logLevel: "error",
    base: "./",
    plugins: [reactCompiler()],
    oxc: { jsx: { runtime: "automatic", importSource: "react" } },
    build: {
      outDir: folder,
      emptyOutDir: true,
      target: [...BROWSER_TARGETS],
      chunkSizeWarningLimit: 4096,
      // The audio worklet is a small script: it stays a file, as in the package.
      assetsInlineLimit: 0,
      modulePreload: false,
      license: { fileName: "third-party-licenses.md" },
      rollupOptions: {
        input: { "voice-page": join(import.meta.dirname, "src/main-voice.tsx") },
        output: {
          entryFileNames: "assets/[name]-[hash].js",
          // The names of the files of the voice have their hash already.
          assetFileNames: "assets/[name][extname]",
          codeSplitting: false,
        },
      },
    },
  })) as Rolldown.RolldownOutput;
  const names = await nameFiles(join(folder, "assets"), [], new Map());
  copyFileSync(fileURLToPath(import.meta.resolve("@beff/aula-voice/notices")), join(folder, "THIRD-PARTY-NOTICES.txt"));
  return `assets/${names.get(basename(output[0].fileName)) ?? ""}`;
}
