// The Vite configuration of the app's one build (packages/aula-player, ADR 04): its
// vite.config.ts calls `appBuild` with its folder and output.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, parse } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { AULA_VOICE_RELEASE } from "aula-voice";
import { BROWSER_TARGETS, BROWSERS } from "aula-project";
import compat from "core-js-compat";
import { createServer, type Plugin, type UserConfig } from "vite";

import { buildTag } from "./src/build-tag.ts";
import { versionScript, voiceScript } from "./early.ts";
import { byLanguage, SPLASH_STYLE, splashScript } from "./src/splash/markup.ts";
import { faviconHref, getEngine, PAGE_DATA_ID, PAGE_STYLE } from "aula-engine";
import { reactCompiler } from "aula-engine/web";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The version of `@beff/aula` from its package.json, for the web app footer and the check of a
 * video bundle. */
function aulaPackageVersion(): string {
  const raw: unknown = JSON.parse(readFileSync(here("../aula/package.json"), "utf8"));
  if (typeof raw !== "object" || raw == null) throw new Error("packages/aula/package.json is not an object");
  const version: unknown = Reflect.get(raw, "version");
  if (typeof version !== "string") throw new Error("packages/aula/package.json has no string version");
  return version;
}

/** The git commit SHA for the bug report: the Pages and the npm workflows set `AULA_COMMIT_SHA`. A
 * local build leaves it unset. */
function commitSha(): string {
  const value = process.env["AULA_COMMIT_SHA"];
  return typeof value === "string" ? value : "";
}

/** The hash of `bytes` in the name of a file: 8 hex digits of its SHA-256. */
const contentHash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex").slice(0, 8);

/** The name of the build's folder in `assets/` while Rollup writes the chunks. The
 * `aula-build-folder` plugin replaces it with the build's id. */
const FOLDER = "aula-build-folder-id";

/** The source of aula's mark (#1532): the favicon derives its form from it. */
const MARK = readFileSync(createRequire(import.meta.url).resolve("aula-engine/mark.svg"), "utf8");

/** The one Tailwind build of the repository (#2156), from aula-ui. The build copies it byte for
 * byte as an asset of its own, named by the hash of its content; no app runs Tailwind itself. */
const STYLESHEET = here("../aula-ui/generated/app.css");
const stylesheetBytes = (): Buffer => readFileSync(STYLESHEET);
const stylesheetName = (): string => `assets/app-${contentHash(stylesheetBytes())}.css`;

/** Copies the one stylesheet of the repository into the site and links it from the page. */
function stylesheet(): Plugin {
  return {
    name: "aula-stylesheet",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: stylesheetName(), source: stylesheetBytes() });
    },
    transformIndexHtml: () => [
      { tag: "link", attrs: { rel: "stylesheet", href: `./${stylesheetName()}` }, injectTo: "head" },
    ],
  };
}

/** The loading splash (src/splash/): its style, its error script and its markup go into the
 * page's HTML, so it paints on the first response, before the script bundle. With them go the
 * page's favicon (aula's mark), the page's data element (src/page-data.ts), and two scripts of
 * early.ts: the check of the version of the site, and the request for the weight file, which
 * starts in parallel with the page's finished bundle. The page is a
 * template with three slots (`{{aula:<name>}}`): its language, its title and its data, which a
 * host fills in each page it writes (`player-page` of the engine). It carries the text of each
 * language, and shows the text of its `lang` (#1943). The player lite (`lite.html`,
 * src/main-lite.ts) fills its data itself, downloads no voice and keeps no setting: it has none of
 * these two scripts, and its splash reads no kept mode. */
/** The splash HTML, with aula's mark from `Icon`. Vite loads `html.ts`, because Node cannot load
 * the `.tsx` of aula-ui. */
async function splashHtml(): Promise<string> {
  const server = await createServer({
    configFile: false,
    root: here("."),
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true },
  });
  try {
    const loaded: unknown = await server.ssrLoadModule(here("./src/splash/html.ts"));
    if (typeof loaded !== "object" || loaded == null) throw new Error("the splash HTML module is not an object");
    const markup: unknown = Reflect.get(loaded, "splashMarkup");
    if (typeof markup !== "function") throw new Error("the splash HTML module has no splashMarkup");
    const html: unknown = markup();
    if (typeof html !== "string") throw new Error("splashMarkup did not return a string");
    return html;
  } finally {
    await server.close();
  }
}

function splash(html: string): Plugin {
  return {
    name: "aula-splash",
    transformIndexHtml: (_, context) => [
      {
        tag: "script",
        attrs: { id: PAGE_DATA_ID, type: "application/json" },
        children: "{{aula:data}}",
        injectTo: "head-prepend",
      },
      ...(context.filename.endsWith("/lite.html")
        ? []
        : [
            // The engine keeps this script only in a page of a static host (`player-page`).
            {
              tag: "script",
              attrs: { "data-aula-host": "static" },
              children: versionScript(),
              injectTo: "head-prepend" as const,
            },
            {
              tag: "script",
              children: voiceScript(
                ISOLATION,
                byLanguage((strings) => strings.app.isolationError),
              ),
              injectTo: "head-prepend" as const,
            },
          ]),
      {
        tag: "script",
        children: splashScript(
          byLanguage((strings) => strings.splash.appDidNotLoad),
          !context.filename.endsWith("/lite.html"),
        ),
        injectTo: "head-prepend",
      },
      // The page tokens first (#1270): PAGE_STYLE has the one copy of the page colours, and
      // SPLASH_STYLE (and, later, the one stylesheet, which maps them to Tailwind theme values)
      // uses them.
      { tag: "style", children: PAGE_STYLE, injectTo: "head-prepend" },
      { tag: "style", children: SPLASH_STYLE, injectTo: "head-prepend" },
      { tag: "link", attrs: { rel: "icon", type: "image/svg+xml", href: faviconHref(MARK) }, injectTo: "head" },
      { tag: "div", attrs: { id: "splash" }, children: html, injectTo: "body-prepend" },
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

/** Puts `playerFile` (src/player-file.ts) in place of Vite's preload helper, which Vite puts around
 * each `import()` of a chunk. The helper needs a `window` when the import fails, and the workers have
 * none. `files` has the chunk (`resolveDependencies` of `appBuild`), from the URL `importer`. */
function importHelper(): Plugin {
  return {
    name: "aula-import-helper",
    apply: "build",
    enforce: "pre",
    load: (id) =>
      id === "\0vite/preload-helper.js"
        ? `import { playerFile } from ${JSON.stringify(here("src/player-file.ts"))};
export const __vitePreload = (load, files, importer) => playerFile(new URL(files[0], importer).href, load);`
        : null,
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

/** The name of the service worker of cross-origin isolation while Rollup writes the chunks. The
 * page and the manifest name it: `npmFolder` replaces it with `isolation-<hash>.js`. */
const ISOLATION = "isolation.js";

/** The service worker of cross-origin isolation (src/isolation/isolation-worker.ts), at the root of
 * the output, so its scope is the whole site (#933). It is an entry chunk with no import and no export: a classic script. Its headers come from the engine
 * (`isolationHeaders` of its `site` interface) at build time, as the constant
 * `AULA_ISOLATION_HEADERS` (`appBuild`). `aula dev` sends the headers itself, so its page never
 * registers it. */
function isolationWorker(): Plugin {
  return {
    name: "aula-isolation-worker",
    apply: "build",
    buildStart() {
      this.emitFile({ type: "chunk", id: here("src/isolation/isolation-worker.ts"), fileName: ISOLATION });
    },
  };
}

/** The pages of the build: the player full (the page of a site, src/main.ts) and the player lite
 * (the page of the card of aula-cloud, src/main-lite.ts). */
const PAGES = ["index.html", "lite.html"];

/** The manifest of the build (`build.manifest`): it names the build's folder too. */
const MANIFEST = ".vite/manifest.json";

/** Gives the build's folder its id: 8 hex digits of the SHA-256 of all the build's files, which
 * Rollup wrote with the name `FOLDER` for the folder. The id is the same for the same files, and
 * it changes when one file changes. Only the pages (`PAGES`) and the manifest name the folder: the entry chunks name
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
            if (!PAGES.includes(file.fileName) && file.fileName !== MANIFEST)
              this.error(`${file.fileName} names the build's folder`);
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

/** The license texts of the packages that the build inlines (`build.license`). */
const LICENSES = "third-party-licenses.md";

/** The folder of the notices of the third-party code and data (`thirdPartyNotices`). */
const NOTICES = "third-party-licenses";

/** The names of the files of the player that the CLI looks for (`PlayerFiles` of
 * packages/aula-cli/src/parsers.ts). `aula build` copies no hidden file into a site. */
const PLAYER_FILES = ".player.json";

/** Puts the hash of its bytes in the name of the file `name` of `folder` (`lite.html`:
 * `lite-3f9a1c2b.html`), and gives the new name. */
async function hashName(folder: string, name: string): Promise<string> {
  const { name: stem, ext } = parse(name);
  const hashed = `${stem}-${contentHash(await fs.readFile(join(folder, name)))}${ext}`;
  await fs.rename(join(folder, name), join(folder, hashed));
  return hashed;
}

/** Puts the player in `aula-npm/`. The page template (`index.html`) and the service worker of
 * isolation stay at the root: the worker controls only the pages below its own folder. The
 * root page names the files of `aula-npm/`.
 *
 * Then no file of the player changes, so the player lite, the licenses and the worker get the hash
 * of their bytes in their names. The page and the manifest name the worker, and `PLAYER_FILES`
 * names the player lite. */
function npmFolder(): Plugin {
  return {
    name: "aula-npm-folder",
    apply: "build",
    enforce: "post",
    async writeBundle(output) {
      if (output.dir == null) this.error("the build has no output folder");
      const keep = new Set(["index.html", ISOLATION, "aula-npm"]);
      const npm = join(output.dir, "aula-npm");
      await fs.mkdir(npm, { recursive: true });
      for (const name of await fs.readdir(output.dir)) {
        if (keep.has(name) || name.startsWith(".")) continue;
        await fs.rename(join(output.dir, name), join(npm, name));
      }
      const lite = await hashName(npm, "lite.html");
      await fs.writeFile(join(output.dir, PLAYER_FILES), JSON.stringify({ lite }));
      await hashName(npm, LICENSES);
      for (const name of await fs.readdir(join(npm, NOTICES))) await hashName(join(npm, NOTICES), name);
      const isolation = await hashName(output.dir, ISOLATION);
      for (const name of ["index.html", MANIFEST]) {
        const file = join(output.dir, name);
        const text = await fs.readFile(file, "utf8");
        if (!text.includes(ISOLATION)) this.error(`${name} does not name ${ISOLATION}`);
        await fs.writeFile(file, text.replaceAll(ISOLATION, isolation).replaceAll("./assets/", "./aula-npm/assets/"));
      }
    },
  };
}

/** The packages that the player provides to the code of a video bundle, by the name of their
 * entry chunk (`assets/<id>/<name>.js`). */
const PROVIDED_CHUNKS: Readonly<Record<string, string>> = { "@beff/aula": "aula", "@beff/aula-method": "aula-method" };

/** Writes `assets/<id>/provided.json`: for each package that the player provides, the file of its
 * entry chunk in the build's folder and the names that it exports. `aula build` writes a module of
 * each video bundle from it, and the build worker puts each module on `globalThis` from it. */
function providedModules(): Plugin {
  return {
    name: "aula-provided-modules",
    apply: "build",
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).flatMap((file) => (file.type === "chunk" && file.isEntry ? [file] : []));
      const provided = Object.fromEntries(
        Object.entries(PROVIDED_CHUNKS).map(([name, chunk]) => {
          const found = chunks.find((one) => one.name === chunk) ?? this.error(`no entry chunk ${chunk}`);
          return [name, { file: found.fileName.slice(found.fileName.lastIndexOf("/") + 1), exports: found.exports }];
        }),
      );
      this.emitFile({ type: "asset", fileName: `assets/${FOLDER}/provided.json`, source: JSON.stringify(provided) });
    },
  };
}

/** The notices of the third-party code and data in the wasm and data files that the page copies
 * (#1603), next to `LICENSES` (the packages that the build inlines), in the folder `NOTICES`: the
 * engine component (Skia PathOps, eSpeak NG and its data, the fonts), the G2P data (misaki, spaCy), the Rust crates of the wasm and the Phonon runtime's own
 * third-party code. The same sources as `dist/licenses/` of the npm packages, and the same names
 * with a hash (`npmFolder`). */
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
        this.emitFile({ type: "asset", fileName: `${NOTICES}/${name}`, source: readFileSync(from) });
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
 * is `assets/<id>/index.js`, beside the worker of the pool; the entry of the player lite
 * (`lite.html`, src/main-lite.ts) is `assets/<id>/lite.js`.
 *
 * `<id>` is the build's id (`buildFolder`). The other chunks and assets have a hash of their
 * content in their names, in `assets/`. The player lite, the licenses and the service worker of
 * isolation have one too (`npmFolder`). Thus a browser that has an old copy of a file in its cache
 * never mixes it with the files of a new build (#504). The build copies the one Tailwind CSS file of the repository (#2156). The React
 * part of the page (src/pages/, #1281) goes through the React Compiler (Babel, before Oxc strips
 * the types and makes the JSX calls of the automatic runtime). The base is `./`: each page of a site
 * has a `<base href>` at the site root, so the build works at each path. The site has a page for
 * each video, and no other path (`appType: "mpa"`): `vite preview` answers an unknown path with
 * 404, as a static host does. */
export async function appBuild(options: { root: string; outDir: string }): Promise<UserConfig> {
  // The headers of an isolated page, from the engine: the service worker adds them to each
  // response of a static site.
  const bag = await nodeEngine();
  await using _run = await videoRun(bag);
  const isolationHeaders = getEngine(bag).site.isolationHeaders();
  const html = await splashHtml();
  return {
    root: options.root,
    base: "./",
    appType: "mpa",
    // The footer build tag: aula from packages/aula/package.json, aula-voice from the pinned
    // release, and an optional commit SHA (`AULA_COMMIT_SHA`; empty in a local build).
    define: {
      "import.meta.env.AULA_BUILD_TAG": JSON.stringify(buildTag(aulaPackageVersion(), AULA_VOICE_RELEASE)),
      "import.meta.env.AULA_COMMIT_SHA": JSON.stringify(commitSha()),
      // The version of aula that the page plays: it plays a video bundle of this version only.
      "import.meta.env.AULA_VERSION": JSON.stringify(aulaPackageVersion()),
      AULA_ISOLATION_HEADERS: JSON.stringify(isolationHeaders),
    },
    plugins: [
      reactCompiler(),
      stylesheet(),
      splash(html),
      polyfills(),
      importHelper(),
      isolationWorker(),
      phononSimdOnly(),
      providedModules(),
      buildFolder(),
      npmFolder(),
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
      // `.vite/manifest.json`: the chunks of each page and their imports. test/vite.test.ts reads it
      // (the player lite has no chunk of src/narrator/weights.ts). `aula build` copies no hidden
      // file, and the CLI package leaves it out (packages/aula-cli/scripts/bundle.ts).
      manifest: true,
      // The license texts of the packages that the build inlines (MathJax, React, …): `aula build`
      // copies them into each site with the page, and `thirdPartyNotices` the rest (#1603).
      license: { fileName: LICENSES },
      modulePreload: {
        polyfill: false,
        // The HTML has a `<link rel="modulepreload">` for each file. An `import()` gives its own file
        // to `importHelper`, which names it in the error.
        resolveDependencies: (filename, deps, { hostType }) => (hostType === "html" ? deps : [filename]),
      },
      rollupOptions: {
        input: {
          index: `${options.root}/index.html`,
          lite: `${options.root}/lite.html`,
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
