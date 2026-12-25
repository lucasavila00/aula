// The Vite configuration of the app's one build (packages/aula-player, ADR 04): its
// vite.config.ts calls `appBuild` with its folder and output.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";

import { AULA_VOICE_RELEASE } from "aula-voice";
import { BROWSER_TARGETS, BROWSERS } from "aula-project";
import compat from "core-js-compat";
import { type HtmlTagDescriptor, type Manifest, type Plugin, type UserConfig } from "vite";

import { buildTag } from "./src/build-tag.ts";
import { versionScript, voiceScript } from "./early.ts";
import { CARD_STYLE, cardMarkup } from "./src/splash/card-markup.ts";
import { byLanguage, splashScript } from "./src/splash/markup.ts";
import { SKELETONS, skeletonMarkup, skeletonStyle } from "./src/splash/skeleton.ts";
import { faviconHref, getEngine, PAGE_DATA_ID, PAGE_STYLE, VIDEO_PAGE_MARK } from "aula-engine";
import { PLAYER_FOLDER } from "aula-engine/contract";
import { nameFiles, reactCompiler } from "aula-engine/web";
import { KUMO_BODY } from "aula-ui/kumo";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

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

/** The git commit of the checkout, for the bug report. It is in the hash of the files: the player in the
 * aula program and the player of the npm package are two builds of one commit, and aula-cloud serves the
 * files of the second to a page of the first. */
const commitSha = (): string => execFileSync("git", ["rev-parse", "HEAD"], { cwd: here("."), encoding: "utf8" }).trim();

/** The hash of `bytes` in the name of a file: 8 hex digits of its SHA-256. */
const contentHash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex").slice(0, 8);

/** The name of the file `name` (an entry chunk, or `PROVIDED`) in the code while Rolldown writes the
 * chunks: the code makes the URL of the file at run time, and `nameFiles` puts its last name. */
const fileSlot = (name: string): string => `{{aula-file:${name}}}`;

/** The list of the modules that the player provides (`providedModules`). */
const PROVIDED = "provided";

/** The source of aula's mark (#1532): the favicon derives its form from it. */
const MARK = readFileSync(createRequire(import.meta.url).resolve("aula-engine/mark.svg"), "utf8");

/** The one Tailwind build of the repository (#2156), from aula-ui. The build copies it byte for
 * byte as an asset of its own, named by the hash of its content; no app runs Tailwind itself. */
const STYLESHEET = here("../aula-ui/generated/app.css");
const stylesheetBytes = (): Buffer => readFileSync(STYLESHEET);
const stylesheetName = (): string => `assets/app-${contentHash(stylesheetBytes())}.css`;

/** The CSS of the layout of the skeletons, from the same Tailwind entry: it goes into the page. */
const skeletonCss = (): string => readFileSync(here("../aula-ui/generated/skeleton.css"), "utf8");

/** Copies the one stylesheet of the repository into the site and links it from the page. The link is at the end of the
 * body: a stylesheet in the head holds the first paint, and one in the body holds only what comes after it. So the
 * loading screen paints first, and the script of the page still waits for the stylesheet. */
function stylesheet(): Plugin {
  return {
    name: "aula-stylesheet",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: stylesheetName(), source: stylesheetBytes() });
    },
    transformIndexHtml: () => [
      { tag: "link", attrs: { rel: "stylesheet", href: `./${stylesheetName()}` }, injectTo: "body" },
    ],
  };
}

/** The loading screen `name`, with its HTML `children`. */
const screen = (name: string, children: string): HtmlTagDescriptor => ({
  tag: "section",
  attrs: { id: "splash", "data-aula-screen": name },
  children,
  injectTo: "body-prepend",
});

/** The style `children` of the card or of the skeletons. */
const screenStyle = (name: "card" | "skeleton", children: string): HtmlTagDescriptor => ({
  tag: "style",
  attrs: { "data-aula-screen": name },
  children,
  injectTo: "head-prepend",
});

/** The loading screens (src/splash/): their style, their error script and their markup go into the
 * page's HTML, so they paint on the first response, before the script bundle. `index.html` has the card of a page whose
 * browser speaks and the skeleton of each kind of prebuilt page, each marked with `data-aula-screen`: `player_page` of
 * aula-site keeps one. With them go the
 * page's favicon (aula's mark), the page's data element (src/page-data.ts), and two scripts of
 * early.ts: the check of the version of the site, and the request for the weight file, which
 * starts in parallel with the page's finished bundle. The page is a
 * template with three slots (`{{aula:<name>}}`): its language, its title and its data, which a
 * host fills in each page it writes (`player-page` of the engine). It carries the text of each
 * language, and shows the text of its `lang` (#1943). The player lite (`lite.html`,
 * src/main-lite.ts) fills its data itself, downloads no voice and keeps no setting: it has none of
 * these two scripts, it has only the skeleton of its video box, and its script reads no kept mode. */
function splash(): Plugin {
  return {
    name: "aula-splash",
    transformIndexHtml: async (_, context) => {
      const lite = context.filename.endsWith("/lite.html");
      return [
        {
          tag: "script",
          attrs: { id: PAGE_DATA_ID, type: "application/json" },
          children: "{{aula:data}}",
          injectTo: "head-prepend",
        },
        ...(lite
          ? []
          : [
              // `hostPage` removes the first script, and `player-page` of the engine keeps the second only in a page
              // whose browser speaks.
              {
                tag: "script",
                attrs: { "data-aula-host": "static" },
                children: await versionScript(),
                injectTo: "head-prepend" as const,
              },
              {
                tag: "script",
                attrs: { "data-aula-voice": true },
                children: await voiceScript(
                  ISOLATION,
                  byLanguage((strings) => strings.app.isolationError),
                ),
                injectTo: "head-prepend" as const,
              },
            ]),
        {
          tag: "script",
          children: splashScript(!lite),
          injectTo: "head-prepend",
        },
        // The page tokens first (#1270): PAGE_STYLE has the one copy of the page colours, and
        // the loading screens (and, later, the one stylesheet, which maps them to Tailwind theme values)
        // use them.
        { tag: "style", children: PAGE_STYLE, injectTo: "head-prepend" },
        ...(lite ? [] : [screenStyle("card", CARD_STYLE)]),
        screenStyle("skeleton", skeletonStyle(skeletonCss())),
        { tag: "link", attrs: { rel: "icon", type: "image/svg+xml", href: faviconHref(MARK) }, injectTo: "head" },
        ...(lite ? [] : [screen("card", cardMarkup())]),
        ...(lite ? (["box"] as const) : SKELETONS).map((name) => screen(name, skeletonMarkup(name))),
      ];
    },
  };
}

/** Asks for the sampler (`SAMPLER` of aula-engine) in the head of each page: each page draws with it, and it is the
 * largest file that the first picture needs. So it loads while the script loads. The `fetch` of the page takes this
 * answer (src/pool/page-pool.ts). */
function samplerRequest(): Plugin {
  return {
    name: "aula-sampler-request",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler: (_, { bundle }) => {
        const sampler = Object.values(bundle ?? {}).find(
          (file) => file.type === "asset" && file.names.includes("sampler.wasm"),
        );
        if (sampler == null) throw new Error("the build has no sampler.wasm");
        const attrs = { rel: "preload", as: "fetch", crossorigin: true, href: `./${sampler.fileName}` };
        return [{ tag: "link", attrs, injectTo: "head-prepend" }];
      },
    },
  };
}

/** The body of the pages has the classes that give Kumo aula's colours (ADR 37). */
const kumoBody: Plugin = {
  name: "aula-kumo-body",
  transformIndexHtml: (html) => html.replace("%KUMO_BODY%", () => KUMO_BODY),
};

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
 * `AULA_ISOLATION_HEADERS` (`appBuild`). */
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

/** The manifest of the build (`build.manifest`): it names the files of `assets/` too. */
const MANIFEST = ".vite/manifest.json";

/** The license texts of the packages that the build inlines (`build.license`). */
const LICENSES = "third-party-licenses.md";

/** The folder of the notices of the third-party code and data (`thirdPartyNotices`). */
const NOTICES = "third-party-licenses";

/** The modules that only a dynamic page loads, by their keys in the manifest: the engine and the voices on the
 * page, the worker with the build, the packages that the code of a video imports, and the service worker of isolation. */
const DYNAMIC_MODULES = [
  "src/narrator/live-voices.ts",
  "src/pool/pool-worker.ts",
  "src/pool/pool-worker-main.ts",
  "../aula/src/index.ts",
  "../aula-method/src/index.ts",
  "src/isolation/isolation-worker.ts",
];

/** The notice of the third-party code of the Phonon runtime (`thirdPartyNotices`). */
const PHONON_NOTICE = "phonon-tts-THIRD_PARTY_LICENSES.md";

/** The files of the build that only a dynamic page loads, from its manifest: the files that a
 * page reaches only through `DYNAMIC_MODULES`. */
function dynamicFiles(manifest: Manifest): string[] {
  const keyOf = new Map(Object.entries(manifest).map(([key, { file }]) => [file, key]));
  const reached = (from: readonly string[], stop: readonly string[]): Set<string> => {
    const files = new Set<string>();
    const wanted = [...from];
    for (let key = wanted.pop(); key != null; key = wanted.pop()) {
      const chunk = manifest[key];
      if (chunk == null || files.has(chunk.file) || stop.includes(key)) continue;
      files.add(chunk.file);
      wanted.push(...(chunk.imports ?? []), ...(chunk.dynamicImports ?? []));
      // The script of a worker is an asset with imports of its own.
      wanted.push(...(chunk.assets ?? []).flatMap((file) => keyOf.get(file) ?? []));
    }
    return files;
  };
  for (const key of DYNAMIC_MODULES) if (manifest[key] == null) throw new Error(`the build has no chunk ${key}`);
  const entries = Object.keys(manifest).filter((key) => manifest[key]?.isEntry === true);
  const plain = reached(entries, DYNAMIC_MODULES);
  return [...reached(DYNAMIC_MODULES, [])].filter((file) => !plain.has(file)).toSorted();
}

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

/** The page of the player full that a host shows (`full.html`), from the page template `index`: the page of a prebuilt
 * video, with no slot. The host adds the element `aula-full` and a `<base>` (`AulaPlayer.full` of the contract), and
 * src/main.ts fills the data and the language. */
const hostPage = (index: string): string =>
  index
    .replace(
      /<(script|style|section)\b[^>]*\bdata-aula-(?:host="static"|voice|screen="(?:card|list|article|slides)")[^>]*>.*?<\/\1>/gs,
      "",
    )
    .replace("{{aula:data}}", "")
    .replace("{{aula:title}}", "aula")
    .replace('<html lang="{{aula:lang}}">', `<html ${VIDEO_PAGE_MARK} lang="en">`);

/** Names the files of `assets/` (`nameFiles`) and puts the player in `aula-npm/`. The page template (`index.html`) and the service worker of
 * isolation stay at the root: the worker controls only the pages below its own folder. The
 * root page names the files of `aula-npm/`.
 *
 * Then no file of the player changes, so the page of a host (`hostPage`), the player lite, the licenses and the worker
 * get the hash of their bytes in their names. The page and the manifest name the worker, and `PLAYER_FILES`
 * names the two pages, the list of the provided modules and the files that only a dynamic page loads. */
function npmFolder(): Plugin {
  return {
    name: "aula-npm-folder",
    apply: "build",
    enforce: "post",
    async writeBundle(output, bundle) {
      if (output.dir == null) this.error("the build has no output folder");
      const out = output.dir;
      const list = Object.values(bundle).find(
        (file) => file.type === "asset" && file.names.includes(`${PROVIDED}.json`),
      );
      if (list == null) this.error("the build has no list of the provided modules");
      const slots = new Map([[fileSlot(PROVIDED), basename(list.fileName)]]);
      for (const file of Object.values(bundle))
        if (file.type === "chunk" && file.isEntry) slots.set(fileSlot(file.name), basename(file.fileName));
      const names = await nameFiles(
        join(out, "assets"),
        [...PAGES, MANIFEST].map((file) => join(out, file)),
        slots,
      );
      const provided = `assets/${names.get(basename(list.fileName)) ?? this.error("the list has no name")}`;
      const keep = new Set(["index.html", ISOLATION, basename(PLAYER_FOLDER)]);
      const npm = join(output.dir, PLAYER_FOLDER);
      await fs.mkdir(npm, { recursive: true });
      for (const name of await fs.readdir(output.dir)) {
        if (keep.has(name) || name.startsWith(".")) continue;
        await fs.rename(join(output.dir, name), join(npm, name));
      }
      await fs.writeFile(join(npm, "full.html"), hostPage(await fs.readFile(join(out, "index.html"), "utf8")));
      const full = await hashName(npm, "full.html");
      const lite = await hashName(npm, "lite.html");
      await hashName(npm, LICENSES);
      const notices = new Map<string, string>();
      for (const name of await fs.readdir(join(npm, NOTICES)))
        notices.set(name, await hashName(join(npm, NOTICES), name));
      const isolation = await hashName(output.dir, ISOLATION);
      for (const name of ["index.html", MANIFEST]) {
        const file = join(output.dir, name);
        const text = await fs.readFile(file, "utf8");
        if (!text.includes(ISOLATION)) this.error(`${name} does not name ${ISOLATION}`);
        await fs.writeFile(
          file,
          text.replaceAll(ISOLATION, isolation).replaceAll("./assets/", `./${PLAYER_FOLDER}assets/`),
        );
      }
      const manifest: Manifest = JSON.parse(await fs.readFile(join(output.dir, MANIFEST), "utf8"));
      const notice = notices.get(PHONON_NOTICE) ?? this.error(`the build has no ${PHONON_NOTICE}`);
      const dynamic = [
        ...dynamicFiles(manifest).map((file) => (file === isolation ? file : `${PLAYER_FOLDER}${file}`)),
        `${PLAYER_FOLDER}${NOTICES}/${notice}`,
      ];
      await fs.writeFile(join(output.dir, PLAYER_FILES), JSON.stringify({ full, lite, provided, dynamic }));
    },
  };
}

/** The packages that the player provides to the code of a video bundle, by the name of their
 * entry chunk. */
const PROVIDED_CHUNKS: Readonly<Record<string, string>> = { "@beff/aula": "aula", "@beff/aula-method": "aula-method" };

/** Writes `assets/provided-<hash>.json`: for each package that the player provides, the file of its
 * entry chunk beside it and the names that it exports. `aula build` writes a module of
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
          return [name, { file: fileSlot(chunk), exports: found.exports }];
        }),
      );
      this.emitFile({ type: "asset", name: `${PROVIDED}.json`, source: JSON.stringify(provided) });
    },
  };
}

/** The notices of the third-party code and data in the wasm and data files that the page copies
 * (#1603), next to `LICENSES` (the packages that the build inlines), in the folder `NOTICES`: the
 * engine component (Skia PathOps, the fonts), the Rust crates of the wasm and the Phonon runtime's own
 * third-party code. Each name has a hash (`npmFolder`). */
function thirdPartyNotices(): Plugin {
  const notices: Record<string, string> = {
    "aula-voice-g2p-NOTICE.txt": here("../../crates/aula-voice-g2p/NOTICE"),
    "skia-pathops-NOTICE.txt": here("../../crates/aula-mobject/NOTICE-skia"),
    "fonts-OFL-NunitoSans.txt": here("../../crates/aula-mobject/fonts/OFL.txt"),
    "fonts-OFL-JetBrainsMono.txt": here("../../crates/aula-mobject/fonts/OFL-JetBrainsMono.txt"),
    "fonts-OFL-NotoSans.txt": here("../../crates/aula-mobject/fonts/OFL-NotoSans.txt"),
    [PHONON_NOTICE]: here("node_modules/phonon-tts/THIRD_PARTY_LICENSES.md"),
    // The Rust crates of the engine wasm (aula-engine/scripts/rust-licenses.ts).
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
 * `aula` and `aula-method`, so the repository's bundles import the
 * very modules that the build task runs (aula-project). The worker of the pool is an entry
 * chunk too, `pool-worker` (`saved-worker` on a prebuilt page), not a Vite worker bundle: so it shares those modules with
 * the bundles, and the projects' code calls the engine that the worker loaded. The page's entry
 * is `index`; the entry of the player lite (`lite.html`, src/main-lite.ts) is `lite`.
 *
 * Each chunk and asset is in `assets/`, with a hash of its content in its name (`nameFiles`). The
 * code gets the names of the entry chunks that it loads by URL, and of the list of the provided
 * modules, as constants (`AULA_FILE_*`). The page of a host, the player lite, the licenses and the service worker of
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
  const bag = await pageEngine();
  await using _run = await videoRun(bag);
  const isolationHeaders = getEngine(bag).site.isolationHeaders();
  return {
    root: options.root,
    base: "./",
    appType: "mpa",
    // The footer build tag: aula from packages/aula/package.json, aula-voice from the pinned
    // release, and the commit (`commitSha`).
    define: {
      "import.meta.env.AULA_BUILD_TAG": JSON.stringify(buildTag(aulaPackageVersion(), AULA_VOICE_RELEASE)),
      "import.meta.env.AULA_COMMIT_SHA": JSON.stringify(commitSha()),
      // The version of aula that the page plays: it plays a video bundle of this version only.
      "import.meta.env.AULA_VERSION": JSON.stringify(aulaPackageVersion()),
      AULA_ISOLATION_HEADERS: JSON.stringify(isolationHeaders),
      AULA_FILE_POOL_WORKER: JSON.stringify(`./${fileSlot("pool-worker")}`),
      AULA_FILE_POOL_WORKER_MAIN: JSON.stringify(`./${fileSlot("pool-worker-main")}`),
      AULA_FILE_SAVED_WORKER: JSON.stringify(`./${fileSlot("saved-worker")}`),
      AULA_FILE_PROVIDED: JSON.stringify(`./${fileSlot(PROVIDED)}`),
    },
    plugins: [
      reactCompiler(),
      stylesheet(),
      splash(),
      samplerRequest(),
      kumoBody,
      polyfills(),
      importHelper(),
      isolationWorker(),
      phononSimdOnly(),
      providedModules(),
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
      // (which files only a dynamic page has). `aula build` copies no hidden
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
          "saved-worker": here("src/saved/saved-worker.ts"),
        },
        preserveEntrySignatures: "exports-only",
        output: {
          entryFileNames: "assets/[name]-[hash].js",
        },
      },
    },
  };
}
