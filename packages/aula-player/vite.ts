// The Vite configuration of the app's one build (packages/aula-player, ADR 04): its
// vite.config.ts calls `appBuild` with its folder and output.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { isNarrationLanguage } from "@beff/aula";
import {
  aulaVoiceOf,
  AULA_VOICE_HOST,
  AULA_VOICE_HOST_ES,
  AULA_VOICE_HOST_PT,
  AULA_VOICE_RELEASE,
  AULA_VOICE_WEIGHTS,
  assetPath,
  type Hosts,
  HOSTS_ID,
  LANGUAGE_PIPES,
  PHONON_HOST,
  TAGGER_PT_HOST,
  VOICE_HOST_FIELDS,
} from "aula-voice";
import { MUSIC_HOST } from "aula-music";
import { BROWSER_TARGETS, BROWSERS } from "aula-project";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import reactCompiler from "babel-plugin-react-compiler";
import compat from "core-js-compat";
import type { Plugin, UserConfig } from "vite";

import { buildTag } from "./src/build-tag.ts";
import { voiceScript } from "./src/narrator/early.ts";
import { SPLASH_SCRIPT, SPLASH_STYLE, splashMarkup } from "./src/splash/markup.ts";
import { faviconHref, PAGE_STYLE } from "aula-engine";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The version of `@beff/aula` from its package.json, for the web app footer. */
function aulaPackageVersion(): string {
  const raw: unknown = JSON.parse(readFileSync(here("../aula/package.json"), "utf8"));
  if (typeof raw !== "object" || raw == null) throw new Error("packages/aula/package.json is not an object");
  const version: unknown = Reflect.get(raw, "version");
  if (typeof version !== "string") throw new Error("packages/aula/package.json has no string version");
  return version;
}

/** The git commit SHA for the footer, only when the Pages workflow sets `AULA_COMMIT_SHA`.
 * npm and local builds leave it unset, so the footer shows no hash. */
function commitSha(): string {
  const value = process.env["AULA_COMMIT_SHA"];
  return typeof value === "string" ? value : "";
}

/** The name of the build's folder in `assets/` while Rollup writes the chunks. The
 * `aula-build-folder` plugin replaces it with the build's id. */
const FOLDER = "aula-build-folder-id";

/** Where the page gets the files that are not in the build: aula-voice's weight file, the stems
 * of the music and the files of the Phonon voices (#956): from the host of each family
 * (`AULA_VOICE_HOST`, `MUSIC_HOST`, `PHONON_HOST`), which sends `Access-Control-Allow-Origin: *`.
 * `aula site --copy-assets` and `aula web` change the hosts of the page to the site's
 * `aula-assets/` (`siteHosts` of the CLI, #958). The build has no copy of the files, so the CLI's
 * npm package has none. Each URL holds the file's SHA-256, so the browser cannot keep an old file
 * after a new model (#623). The hosts are in the page's HTML (`HOSTS_ID`, src/hosts.ts), not in its
 * scripts, so the CLI can change them. */
const HOSTS: Hosts = {
  voice: AULA_VOICE_HOST,
  voicePt: AULA_VOICE_HOST_PT,
  voiceEs: AULA_VOICE_HOST_ES,
  music: MUSIC_HOST,
  phonon: PHONON_HOST,
  tagger: TAGGER_PT_HOST,
  // The language this built page declares (#1459): the template is an English page, and
  // `aula site`/`aula web` rewrite it with the language of each root.
  language: "en",
};

/** The early download's weight file of each narration language whose pin differs from the default
 * language's, by tag (`LANGUAGE_PIPES` of `aula-voice`, with its hosts field from
 * `VOICE_HOST_FIELDS`): the rows `voiceScript` embeds as data. Today: the pt-BR and es rows. */
const VOICE_BY_LANGUAGE = Object.fromEntries(
  Object.keys(LANGUAGE_PIPES)
    .filter(isNarrationLanguage)
    .flatMap((language) => {
      const { file } = aulaVoiceOf(language);
      return file.sha256 === AULA_VOICE_WEIGHTS.sha256
        ? []
        : [[language, { path: assetPath(file), hostKey: VOICE_HOST_FIELDS[language] ?? "voice" }]];
    }),
);

/** The source of aula's mark (#1532): the favicon and the splash derive their forms from it. */
const MARK = readFileSync(createRequire(import.meta.url).resolve("aula-engine/mark.svg"), "utf8");

/** The loading splash (src/splash/): its style, its error script and its markup go into the
 * page's HTML, so it paints on the first response, before the script bundle. With them go the
 * page's favicon (aula's mark), the page's hosts (src/hosts.ts) and the request for the weight
 * file (src/narrator/early.ts), which starts in parallel with the bundle. */
function splash(): Plugin {
  return {
    name: "aula-splash",
    transformIndexHtml: () => [
      {
        tag: "script",
        attrs: { id: HOSTS_ID, type: "application/json" },
        children: JSON.stringify(HOSTS),
        injectTo: "head-prepend",
      },
      {
        tag: "script",
        children: voiceScript(assetPath(AULA_VOICE_WEIGHTS), VOICE_BY_LANGUAGE),
        injectTo: "head-prepend",
      },
      { tag: "script", children: SPLASH_SCRIPT, injectTo: "head-prepend" },
      // The page tokens first (#1270): PAGE_STYLE has the one copy of the page colours, and
      // SPLASH_STYLE (and, later, app.css, which does not declare them again) uses them.
      { tag: "style", children: PAGE_STYLE, injectTo: "head-prepend" },
      { tag: "style", children: SPLASH_STYLE, injectTo: "head-prepend" },
      { tag: "link", attrs: { rel: "icon", type: "image/svg+xml", href: faviconHref(MARK) }, injectTo: "head" },
      { tag: "div", attrs: { id: "splash" }, children: splashMarkup("en", MARK), injectTo: "body-prepend" },
    ],
  };
}

/** The default WebAssembly file of each build of `phonon-tts` (#934): its `init` loads
 * `phonon_tts_bg.wasm` (no SIMD) when it gets no module. The app always gives the SIMD file
 * (the page compiles it, src/pool/phonon-wasm.ts), so the default is never loaded. Vite emits each file that a
 * `new URL(…, import.meta.url)` names: the plugin removes that one name, so the build and the
 * CLI package do not carry two files of 5 MB that no page loads. A new runtime without the name
 * stops the build. */
function phononSimdOnly(): Plugin {
  const DEFAULT = "new URL('phonon_tts_bg.wasm', import.meta.url)";
  return {
    name: "aula-phonon-simd-only",
    enforce: "pre",
    transform(code, id) {
      if (!/phonon-tts\/wasm(-threads)?\/phonon_tts\.js$/.test(id)) return null;
      if (!code.includes(DEFAULT)) this.error(`${id} has no default WebAssembly file: check the plugin`);
      return code.replace(DEFAULT, `(() => { throw new Error("aula gives phonon-tts its SIMD file"); })()`);
    },
  };
}

/** The module `virtual:polyfills`: an import of each core-js module of the language (`es.*`) that a
 * supported browser needs (`BROWSERS`, #1051), as Babel's `useBuiltIns: "entry"` does. It has no
 * module of the web APIs (`web.*`): they replace the browser's own (`structuredClone`), and they
 * stop the audio worklet. The first import of each realm's
 * entry (the page, the worker of the pool, the audio worklet) is this module, so the polyfills,
 * `Symbol.dispose` with them (#1047), are there before the app's code runs. */
function polyfills(): Plugin {
  const ID = "virtual:polyfills";
  return {
    name: "aula-polyfills",
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    load(id) {
      if (id !== `\0${ID}`) return null;
      // By path: the module has no folder, so a bare `core-js` resolves from no package.
      const modules = join(dirname(createRequire(import.meta.url).resolve("core-js/package.json")), "modules");
      const { list } = compat({ targets: BROWSERS, modules: [/^es\./] });
      return list.map((name) => `import ${JSON.stringify(join(modules, `${name}.js`))};`).join("\n");
    },
  };
}

/** The service worker of cross-origin isolation (src/isolation/isolation-worker.ts), as
 * `isolation.js` at the root of the output, so its scope is the whole site (#933). It is an entry
 * chunk with no import and no export: a classic script. `aula web` sends the headers itself, so
 * its page never registers it. */
function isolationWorker(): Plugin {
  return {
    name: "aula-isolation-worker",
    apply: "build",
    buildStart() {
      this.emitFile({ type: "chunk", id: here("src/isolation/isolation-worker.ts"), fileName: "isolation.js" });
    },
  };
}

/** Gives the build's folder its id: 8 hex digits of the SHA-256 of all the build's files, which
 * Rollup wrote with the name `FOLDER` for the folder. The id is the same for the same files, and
 * it changes when one file changes. Only `index.html` names the folder: the entry chunks name
 * each other with `./`. A chunk with a hashed name that named the folder would keep its name
 * when the id changes, so the build stops on it. Rolldown writes no new name of a chunk from
 * `generateBundle`, so the plugin renames the folder after the write. */
function buildFolder(): Plugin {
  let id = "";
  return {
    name: "aula-build-folder",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const files = Object.values(bundle).toSorted((a, b) => (a.fileName < b.fileName ? -1 : 1));
        const hash = createHash("sha256");
        for (const file of files) hash.update(file.fileName).update(file.type === "chunk" ? file.code : file.source);
        id = hash.digest("hex").slice(0, 8);
        for (const file of files) {
          if (file.type === "chunk") {
            if (file.code.includes(FOLDER) && !file.fileName.startsWith(`assets/${FOLDER}/`))
              this.error(`${file.fileName} has a hashed name and names the build's folder`);
          } else if (typeof file.source === "string" && file.source.includes(FOLDER)) {
            if (file.fileName !== "index.html") this.error(`${file.fileName} names the build's folder`);
            file.source = file.source.replaceAll(FOLDER, id);
          }
        }
      },
    },
    async writeBundle(output) {
      if (output.dir == null) this.error("the build has no output folder");
      await fs.rename(join(output.dir, "assets", FOLDER), join(output.dir, "assets", id));
    },
  };
}

/** The notices of the third-party code and data in the wasm and data files that the page copies
 * (#1603), next to `third-party-licenses.md` (the packages that the build inlines), in
 * `third-party-licenses/`: the engine component (Skia PathOps, eSpeak NG and its data, the fonts),
 * the G2P data (misaki, spaCy), the Rust crates of the wasm and the Phonon runtime's own
 * third-party code. The same sources and
 * names as `dist/licenses/` of the npm packages. */
function thirdPartyNotices(): Plugin {
  const notices: Record<string, string> = {
    "aula-voice-g2p-NOTICE.txt": here("../../crates/aula-voice-g2p/NOTICE"),
    "espeak-ng-COPYING.txt": here("../../crates/aula-voice-g2p/espeak/COPYING"),
    "misaki-LICENSE.txt": here("../../crates/aula-voice-g2p/LICENSE-misaki"),
    "spacy-LICENSE.txt": here("../../crates/aula-voice-g2p/LICENSE-spacy"),
    "spacy-en_core_web_sm-LICENSE.txt": here("../../crates/aula-voice-g2p/LICENSE-en_core_web_sm"),
    "skia-pathops-NOTICE.txt": here("../../crates/aula-mobject/NOTICE-skia"),
    "fonts-OFL-NunitoSans.txt": here("../../crates/aula-mobject/fonts/OFL.txt"),
    "fonts-OFL-JetBrainsMono.txt": here("../../crates/aula-mobject/fonts/OFL-JetBrainsMono.txt"),
    "fonts-OFL-NotoSans.txt": here("../../crates/aula-mobject/fonts/OFL-NotoSans.txt"),
    "phonon-tts-THIRD_PARTY_LICENSES.md": here("node_modules/phonon-tts/THIRD_PARTY_LICENSES.md"),
    // The Rust crates of the engine and renderer wasm (aula-engine/scripts/rust-licenses.ts).
    "rust-crates-LICENSES.txt": here("../aula-engine/src/generated/rust-crates-LICENSES.txt"),
  };
  return {
    name: "aula-third-party-notices",
    apply: "build",
    generateBundle() {
      for (const [name, from] of Object.entries(notices)) {
        this.emitFile({ type: "asset", fileName: `third-party-licenses/${name}`, source: readFileSync(from) });
      }
    },
  };
}

/** A build of the app from the package in `root` (its index.html and entry file) into
 * `outDir`. The engine and the framework package are entry chunks of their own,
 * `assets/<id>/aula.js` and `assets/<id>/aula-method.js`, so the workspace's bundles import the
 * very modules that the build task runs (aula-project). The worker of the pool is an entry
 * chunk too, `assets/<id>/pool-worker.js`, not a Vite worker bundle: so it shares those modules with
 * the bundles, and the projects' code calls the engine that the worker loaded. The page's entry
 * is `assets/<id>/index.js`, beside the worker of the pool.
 *
 * `<id>` is the build's id (`buildFolder`). The other chunks and assets have a hash of their
 * content in their names, in `assets/`. Thus `index.html` is the only file with a fixed name, and
 * a browser that has an old copy of a file in its cache never mixes it with the files of a new
 * build (#504). One Tailwind CSS build, from src/app.css. The React part of the page (src/pages/,
 * #1281) goes through the React Compiler (Babel, before Oxc strips the types and makes the JSX
 * calls of the automatic runtime). The base is `./`: each page of a site
 * has a `<base href>` at the site root, so the build works at each path. The site has a page for
 * each video, and no other path (`appType: "mpa"`): `vite preview` answers an unknown path with
 * 404, as a static host does. */
export function appBuild(options: { root: string; outDir: string }): UserConfig {
  return {
    root: options.root,
    base: "./",
    appType: "mpa",
    // The footer build tag: aula from packages/aula/package.json, aula-voice from the pinned
    // release, and an optional commit SHA (Pages sets `AULA_COMMIT_SHA`; empty otherwise).
    define: {
      "import.meta.env.AULA_BUILD_TAG": JSON.stringify(buildTag(aulaPackageVersion(), AULA_VOICE_RELEASE)),
      "import.meta.env.AULA_COMMIT_SHA": JSON.stringify(commitSha()),
    },
    plugins: [
      babel({ include: /\/src\/pages\/[^?]*\.tsx?$/, plugins: [reactCompiler] }),
      tailwindcss(),
      splash(),
      polyfills(),
      isolationWorker(),
      phononSimdOnly(),
      buildFolder(),
      thirdPartyNotices(),
    ],
    oxc: { jsx: { runtime: "automatic", importSource: "react" } },
    // The thread build's helper workers (rayon's `workerHelpers.js`) import the runtime again.
    worker: { format: "es", plugins: () => [polyfills(), phononSimdOnly()] },
    build: {
      outDir: options.outDir,
      emptyOutDir: true,
      // The syntax of each bundle (the page, the workers, the worklet, the service worker) is
      // lowered to the supported browsers (#1051).
      target: [...BROWSER_TARGETS],
      chunkSizeWarningLimit: 4096,
      // The license texts of the packages that the build inlines (MathJax, React, …): `aula site`
      // copies them into each site with the page, and `thirdPartyNotices` the rest (#1603).
      license: { fileName: "third-party-licenses.md" },
      modulePreload: {
        polyfill: false,
        // `pool-worker.js` is an entry chunk that runs in a Web Worker (no `document`): keep
        // `<link rel="modulepreload">` in HTML while skipping Vite's DOM preload helper for JS dynamic imports.
        resolveDependencies: (_filename, deps, { hostType }) => (hostType === "html" ? deps : []),
      },
      rollupOptions: {
        input: {
          index: `${options.root}/index.html`,
          aula: here("../aula/src/index.ts"),
          "aula-method": here("../aula-method/src/index.ts"),
          "pool-worker": here("src/pool/pool-worker.ts"),
          "pool-worker-main": here("src/pool/pool-worker-main.ts"),
          // The task modules of the pool: they import the entry chunks, so they are entry chunks in
          // the build's folder too (a chunk with a hashed name must not name the folder).
          "build-task": here("src/build/build-task.ts"),
          "render-task": here("src/render/render-task.ts"),
          "cue-task": here("../aula-voice/src/cue-task.ts"),
        },
        preserveEntrySignatures: "exports-only",
        output: {
          entryFileNames: `assets/${FOLDER}/[name].js`,
        },
      },
    },
  };
}
