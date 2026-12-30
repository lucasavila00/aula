// The Vite configuration of the app's one build (packages/aula-player, ADR 04): its
// vite.config.ts calls `appBuild` with its folder and output.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";

import compat from "core-js-compat";
import { type HtmlTagDescriptor, type Manifest, type Plugin, type UserConfig } from "vite";

import { BROWSER_TARGETS, BROWSERS } from "./browsers.ts";
import { versionScript, voiceScript } from "./early.ts";
import { splashScript } from "./src/splash/markup.ts";
import { SKELETONS, skeletonMarkup, skeletonStyle } from "./src/splash/skeleton.ts";
import { faviconHref, PAGE_DATA_ID, PAGE_STYLE, VIDEO_PAGE_MARK } from "aula-engine";
import { PLAYER_FOLDER } from "aula-engine/contract";
import { nameFiles, reactCompiler } from "aula-engine/web";
import { KUMO_BODY } from "aula-ui/kumo";

/** The version of aula-voice (https://github.com/lucasavila00/aula-voice) of the English voice: its release `v<version>`. */
const AULA_VOICE_VERSION = "0.0.21-george";

const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/** The version of `@beff/aula` from its package.json, for the bug report and Info. */
function aulaPackageVersion(): string {
  const raw: unknown = JSON.parse(readFileSync(here("../aula/package.json"), "utf8"));
  if (typeof raw !== "object" || raw == null) throw new Error("packages/aula/package.json is not an object");
  const version: unknown = Reflect.get(raw, "version");
  if (typeof version !== "string") throw new Error("packages/aula/package.json has no string version");
  return version;
}

/** The git commit of the checkout, for the bug report and Info. It is in the hash of the files: the player in the
 * aula program and the player of the npm package are two builds of one commit, and aula-cloud serves the
 * files of the second to a page of the first. */
const commitSha = (): string => execFileSync("git", ["rev-parse", "HEAD"], { cwd: here("."), encoding: "utf8" }).trim();

/** The hash of `bytes` in the name of a file: 8 hex digits of its SHA-256. */
const contentHash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex").slice(0, 8);

/** The name of the file `name` (an entry chunk) in the code while Rolldown writes the
 * chunks: the code makes the URL of the file at run time, and `nameFiles` puts its last name. */
const fileSlot = (name: string): string => `{{aula-file:${name}}}`;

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

/** The loading screens (src/splash/): their style, their error script and their markup go into the
 * page's HTML, so they paint on the first response, before the script bundle. `index.html` has the skeleton of each kind of page, each marked with `data-aula-screen`: `player_page` of
 * aula-site keeps one. With them go the
 * page's favicon (aula's mark), the page's data element (src/page-data.ts), and two scripts of
 * early.ts: the check of the version of the site, and the request for the weight file, which
 * starts in parallel with the page's finished bundle. The page is a
 * template with three slots (`{{aula:<name>}}`): its language, its title and its data, which a
 * host fills in each page it writes (`player_page` of aula-site). It carries the text of each
 * language, and shows the text of its `lang` (#1943). The player lite (`lite.html`,
 * src/main-lite.ts) has no data element, downloads no voice and keeps no setting: it has none of
 * these two scripts, it has only the skeleton of its video box, and its script reads no kept mode. */
function splash(): Plugin {
  return {
    name: "aula-splash",
    transformIndexHtml: async (_, context) => {
      const lite = context.filename.endsWith("/lite.html");
      return [
        ...(lite
          ? []
          : [
              {
                tag: "script",
                attrs: { id: PAGE_DATA_ID, type: "application/json" },
                children: "{{aula:data}}",
                injectTo: "head-prepend" as const,
              },
              // `hostPage` removes these scripts, and `player_page` of aula-site keeps the last one only in a page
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
                children: await voiceScript(),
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
        { tag: "style", children: skeletonStyle(skeletonCss()), injectTo: "head-prepend" },
        { tag: "link", attrs: { rel: "icon", type: "image/svg+xml", href: faviconHref(MARK) }, injectTo: "head" },
        ...(lite ? (["box"] as const) : SKELETONS).map((name) => screen(name, skeletonMarkup(name))),
      ];
    },
  };
}

/** Asks for the sampler (`SAMPLER` of aula-engine) in the head of each page: each page draws with it, and it is the
 * largest file that the first picture needs. So it loads while the script loads. The `fetch` of the page takes this
 * answer (src/workers/page-workers.ts). */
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

/** Leaves out each WebAssembly file that no chunk names: Vite writes the file of each `new URL()` that it reads, also of
 * code that the page does not use (the engine of aula-engine). */
function usedWasm(): Plugin {
  return {
    name: "aula-used-wasm",
    apply: "build",
    generateBundle(_, bundle) {
      const code = Object.values(bundle).flatMap((file) => (file.type === "chunk" ? [file.code] : []));
      for (const name of Object.keys(bundle))
        // oxlint-disable-next-line typescript/no-dynamic-delete -- the way to drop a file of a bundle
        if (name.endsWith(".wasm") && !code.some((text) => text.includes(basename(name)))) delete bundle[name];
    },
  };
}

/** The module `virtual:polyfills`: an import of each core-js module of the language (`es.*`) that a
 * supported browser needs (`BROWSERS`, #1051), as Babel's `useBuiltIns: "entry"` does. It has no
 * module of the web APIs (`web.*`): they replace the browser's own (`structuredClone`), and they
 * stop the audio worklet. The first import of each realm's
 * entry (the page, each worker, the audio worklet) is this module, so the polyfills,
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

/** The pages of the build: the player full (the page of a site, src/main.ts) and the player lite
 * (the page of the card of aula-cloud, src/main-lite.ts). */
const PAGES = ["index.html", "lite.html"];

/** The manifest of the build (`build.manifest`): it names the files of `assets/` too. */
const MANIFEST = ".vite/manifest.json";

/** The license texts of the packages that the build inlines (`build.license`). */
const LICENSES = "third-party-licenses.md";

/** The folder of the notices of the third-party code and data (`thirdPartyNotices`). */
const NOTICES = "third-party-licenses";

/** The workers of the page, by their keys in the manifest. */
const PAINT_WORKER = "src/workers/paint-worker.ts";
const BITMAP_WORKER = "src/workers/bitmap-worker.ts";
const VOICE_WORKER = "src/workers/voice-worker.ts";

/** The files of the build that only a page whose browser speaks loads, from its manifest: the files that a page reaches
 * only through the voice worker. */
function liveFiles(manifest: Manifest): string[] {
  const reached = (from: readonly string[]): Set<string> => {
    const files = new Set<string>();
    const wanted = [...from];
    for (let key = wanted.pop(); key != null; key = wanted.pop()) {
      const chunk = manifest[key];
      if (chunk == null || files.has(chunk.file)) continue;
      files.add(chunk.file);
      for (const file of chunk.assets ?? []) files.add(file);
      wanted.push(...(chunk.imports ?? []), ...(chunk.dynamicImports ?? []));
    }
    return files;
  };
  if (manifest[VOICE_WORKER] == null) throw new Error(`the build has no chunk ${VOICE_WORKER}`);
  const others = Object.keys(manifest).filter((key) => key !== VOICE_WORKER && manifest[key]?.isEntry === true);
  const plain = reached(others);
  return [...reached([VOICE_WORKER])].filter((file) => !plain.has(file)).toSorted();
}

/** The names of the files of the player that `aula build` and `aula player` (crates/aula-runtime/src/player.rs) look for.
 * They copy no hidden file. */
const PLAYER_FILES = ".player.json";

/** Puts the hash of its bytes in the name of the file `name` of `folder` (`lite.html`:
 * `lite-3f9a1c2b.html`), and gives the new name. */
async function hashName(folder: string, name: string): Promise<string> {
  const { name: stem, ext } = parse(name);
  const hashed = `${stem}-${contentHash(await fs.readFile(join(folder, name)))}${ext}`;
  await fs.rename(join(folder, name), join(folder, hashed));
  return hashed;
}

/** The page of the player full that a host shows (`full.html`), from the page template `index`: the page of a
 * video whose sounds are files, with no slot and no data element. The host adds the element `aula-start` and a `<base>` (`PlayerList.full` of the contract), and
 * src/main.ts sets the language. */
const hostPage = (index: string): string =>
  index
    .replace(
      /<(script|section)\b[^>]*\bdata-aula-(?:host="static"|voice|screen="(?:list|article|slides)")[^>]*>.*?<\/\1>/gs,
      "",
    )
    .replace(`<script id="${PAGE_DATA_ID}" type="application/json">{{aula:data}}</script>`, "")
    .replace("{{aula:title}}", "aula")
    .replace('<html lang="{{aula:lang}}">', `<html ${VIDEO_PAGE_MARK} lang="en">`);

/** Names the files of `assets/` (`nameFiles`) and puts the player in `aula-npm/`. The page template (`index.html`) stays at the root. The
 * root page names the files of `aula-npm/`.
 *
 * Then no file of the player changes, so the page of a host (`hostPage`), the player lite and the licenses
 * get the hash of their bytes in their names. `PLAYER_FILES`
 * names the two pages and the files of the voice worker. */
function npmFolder(): Plugin {
  return {
    name: "aula-npm-folder",
    apply: "build",
    enforce: "post",
    async writeBundle(output, bundle) {
      if (output.dir == null) this.error("the build has no output folder");
      const out = output.dir;
      const slots = new Map<string, string>();
      for (const file of Object.values(bundle))
        if (file.type === "chunk" && file.isEntry) slots.set(fileSlot(file.name), basename(file.fileName));
      await nameFiles(
        join(out, "assets"),
        [...PAGES, MANIFEST].map((file) => join(out, file)),
        slots,
      );
      const keep = new Set(["index.html", basename(PLAYER_FOLDER)]);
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
      for (const name of await fs.readdir(join(npm, NOTICES))) await hashName(join(npm, NOTICES), name);
      for (const name of ["index.html", MANIFEST]) {
        const file = join(output.dir, name);
        const text = await fs.readFile(file, "utf8");
        await fs.writeFile(file, text.replaceAll("./assets/", `./${PLAYER_FOLDER}assets/`));
      }
      const manifest: Manifest = JSON.parse(await fs.readFile(join(output.dir, MANIFEST), "utf8"));
      const live = liveFiles(manifest).map((file) => `${PLAYER_FOLDER}${file}`);
      await fs.writeFile(join(output.dir, PLAYER_FILES), JSON.stringify({ full, lite, live }));
    },
  };
}

/** The notices of the third-party code and data in the wasm and data files that the page copies
 * (#1603), next to `LICENSES` (the packages that the build inlines), in the folder `NOTICES`: the
 * engine component (Skia PathOps, the fonts) and the Rust crates of the wasm. Each name has a hash (`npmFolder`). */
function thirdPartyNotices(): Plugin {
  const notices: Record<string, string> = {
    "aula-voice-g2p-NOTICE.txt": here("../../crates/aula-voice-g2p/NOTICE"),
    "skia-pathops-NOTICE.txt": here("../../crates/aula-mobject/NOTICE-skia"),
    "fonts-OFL-NunitoSans.txt": here("../../crates/aula-mobject/fonts/OFL.txt"),
    "fonts-OFL-JetBrainsMono.txt": here("../../crates/aula-mobject/fonts/OFL-JetBrainsMono.txt"),
    "fonts-OFL-NotoSans.txt": here("../../crates/aula-mobject/fonts/OFL-NotoSans.txt"),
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
 * `outDir`. The three workers are entry chunks, `paint-worker`, `bitmap-worker` and `voice-worker`, not Vite worker bundles: so they share
 * their code with the page. The page's entry
 * is `index`; the entry of the player lite (`lite.html`, src/main-lite.ts) is `lite`.
 *
 * Each chunk and asset is in `assets/`, with a hash of its content in its name (`nameFiles`). The
 * code gets the names of the entry chunks that it loads by URL as constants (`AULA_FILE_*`). The page of a host, the player lite and the licenses have one too (`npmFolder`). Thus a browser that has an old copy of a file in its cache
 * never mixes it with the files of a new build (#504). The build copies the one Tailwind CSS file of the repository (#2156). The React
 * part of the page (src/pages/, #1281) goes through the React Compiler (Babel, before Oxc strips
 * the types and makes the JSX calls of the automatic runtime). The base is `./`: each page of a site
 * has a `<base href>` at the site root, so the build works at each path. The site has a page for
 * each video, and no other path (`appType: "mpa"`): `vite preview` answers an unknown path with
 * 404, as a static host does. */
export function appBuild(options: { root: string; outDir: string }): UserConfig {
  return {
    root: options.root,
    base: "./",
    appType: "mpa",
    // The facts of the build (src/build-facts.ts) and the names of the files of the workers.
    define: {
      "import.meta.env.AULA_VERSION": JSON.stringify(aulaPackageVersion()),
      "import.meta.env.AULA_VOICE_VERSION": JSON.stringify(AULA_VOICE_VERSION),
      "import.meta.env.AULA_COMMIT": JSON.stringify(commitSha()),
      AULA_FILE_PAINT_WORKER: JSON.stringify(`./${fileSlot("paint-worker")}`),
      AULA_FILE_BITMAP_WORKER: JSON.stringify(`./${fileSlot("bitmap-worker")}`),
      AULA_FILE_VOICE_WORKER: JSON.stringify(`./${fileSlot("voice-worker")}`),
    },
    plugins: [
      reactCompiler(),
      stylesheet(),
      splash(),
      samplerRequest(),
      kumoBody,
      polyfills(),
      importHelper(),
      usedWasm(),
      npmFolder(),
      thirdPartyNotices(),
    ],
    oxc: { jsx: { runtime: "automatic", importSource: "react" } },
    worker: { format: "es", plugins: () => [polyfills()] },
    build: {
      outDir: options.outDir,
      emptyOutDir: true,
      // The syntax of each bundle (the page, the workers, the worklet) is
      // lowered to the supported browsers (#1051).
      target: [...BROWSER_TARGETS],
      chunkSizeWarningLimit: 4096,
      // `.vite/manifest.json`: the chunks of each page and their imports. test/vite.test.ts reads it
      // (which files only a page whose browser speaks has). `aula build` copies no hidden
      // file, and the CLI package leaves it out (packages/aula-cli/scripts/bundle.ts).
      manifest: true,
      // The license texts of the packages that the build inlines (React, …): `aula build`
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
          "paint-worker": here(PAINT_WORKER),
          "bitmap-worker": here(BITMAP_WORKER),
          "voice-worker": here(VOICE_WORKER),
        },
        output: {
          entryFileNames: "assets/[name]-[hash].js",
        },
      },
    },
  };
}

/** Puts the script, the stylesheet, the mode and the icon of the page of the sounds in its HTML: a browser loads no module
 * script from a page of the disk, and `aula speak` and `aula music` write one file. */
function onePage(): Plugin {
  return {
    name: "aula-one-page",
    apply: "build",
    enforce: "post",
    transformIndexHtml: () => [
      { tag: "script", children: splashScript(false), injectTo: "head" },
      { tag: "style", children: PAGE_STYLE, injectTo: "head" },
      { tag: "style", children: stylesheetBytes().toString("utf8"), injectTo: "head" },
      { tag: "link", attrs: { rel: "icon", type: "image/svg+xml", href: faviconHref(MARK) }, injectTo: "head" },
    ],
    generateBundle(_, bundle) {
      const files = Object.values(bundle);
      const [script, ...more] = files.filter((file) => file.type === "chunk");
      const page = files.find((file) => file.type === "asset" && file.fileName === "sounds.html");
      if (script == null || more.length > 0) this.error("the page of the sounds must have one script");
      if (page?.type !== "asset") this.error("the build has no sounds.html");
      const code = script.code.replaceAll("</script", "<\\/script");
      const tag = `<script type="module">${code}</script>`;
      const html = String(page.source).replace(/<script type="module"[^>]*><\/script>/, "");
      page.source = html.replace("</body>", () => `${tag}</body>`);
      // oxlint-disable-next-line typescript/no-dynamic-delete -- the way to drop a file of a bundle
      delete bundle[script.fileName];
    },
  };
}

/** The build of the page of the sounds of `aula speak` and of `aula music` (src/main-sounds.tsx): one HTML file, `sounds.html`, a
 * template with the slots `{{aula:title}}` and `{{aula:sounds}}` (`sounds_page` of aula-site). */
export function soundsBuild(options: { root: string; outDir: string }): UserConfig {
  return {
    root: options.root,
    plugins: [reactCompiler(), kumoBody, onePage()],
    oxc: { jsx: { runtime: "automatic", importSource: "react" } },
    build: {
      outDir: options.outDir,
      emptyOutDir: true,
      target: [...BROWSER_TARGETS],
      chunkSizeWarningLimit: 4096,
      modulePreload: false,
      rollupOptions: { input: `${options.root}/sounds.html`, output: { codeSplitting: false } },
    },
  };
}
