// `pnpm build`: writes dist/ of @beff/aula-cloud, the published package, with the Worker. The build
// of @beff/aula-cloud runs it first, then adds its command. It bundles the Worker (src/index.ts
// and its dependencies) into one ES module, dist/worker.js, with node:* and cloudflare:* external:
// the Wrangler of an install bundles it again from node_modules. It writes in the version of
// @beff/aula as AULA_VERSION (behind.ts) and the version of @beff/aula-cloud as AULA_CLOUD_VERSION:
// the version of the Inertia pages (src/inertia.ts), and the favicon of those pages, from aula's mark, as
// AULA_FAVICON. It writes in the git commit of the checkout as AULA_COMMIT_SHA, for
// About (src/bar.ts). It embeds the view of
// the tool show (../aula-cloud-client/dist/card.html) as the constant CARD_HTML (src/show.ts). It copies the web app (../aula-cloud-client/dist/app/) into
// dist/public/app/: the static assets of an install, served at /app/. The names of the script and
// the style have a hash of their content: Vite's manifest gives them, for the constants APP_SCRIPT
// and APP_STYLE (src/inertia.ts), and stays out of dist/. It writes dist/public/_headers, with which
// Cloudflare sets the headers of these files. The license file of each
// package that the bundles inline goes into dist/licenses/: the client's licenses are copied, and
// the license of each package that the Worker inlines is written. A package with no license file
// gets a note of its license field; a package with neither stops the build.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { cloud } from "aula-engine/cloud";
import { faviconLink } from "aula-engine/mark";
import * as esbuild from "esbuild-wasm";

import { ISOLATION } from "../src/isolation.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const CLIENT = join(PACKAGE, "../aula-cloud-client/dist");
const PUBLISHED = join(PACKAGE, "../aula-cloud");
const DIST = join(PUBLISHED, "dist");
const aulaManifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "../aula/package.json"), "utf8"));
const aulaVersion: unknown = Reflect.get(Object(aulaManifest), "version");
if (typeof aulaVersion !== "string") throw new Error("the package.json of @beff/aula has no version");
const cloudManifest: unknown = JSON.parse(readFileSync(join(PUBLISHED, "package.json"), "utf8"));
const cloudVersion: unknown = Reflect.get(Object(cloudManifest), "version");
if (typeof cloudVersion !== "string") throw new Error("the package.json of @beff/aula-cloud has no version");

const mark = readFileSync(fileURLToPath(import.meta.resolve("aula-engine/mark.svg")), "utf8");

rmSync(DIST, { recursive: true, force: true });
const card = readFileSync(join(CLIENT, "card.html"), "utf8");
const appManifest: unknown = JSON.parse(readFileSync(join(CLIENT, "app/.vite/manifest.json"), "utf8"));
/** The name of the built file of `source` in dist/app/, from Vite's manifest. */
function builtName(source: string): string {
  const file: unknown = Reflect.get(Object(Reflect.get(Object(appManifest), source)), "file");
  if (typeof file !== "string") throw new Error(`the manifest of the web app has no ${source}`);
  return file;
}
const worker = await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: ["src/index.ts"],
  outfile: join(DIST, "worker.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2024",
  // The conditions of workerd, as Wrangler bundles a Worker.
  conditions: ["workerd", "worker", "browser"],
  // The modules of workerd: nodejs_compat (wrangler.jsonc of the project) gives node:*. The
  // wasm file of the cloud component stays an import next to dist/worker.js: Wrangler compiles it
  // to a WebAssembly.Module with its CompiledWasm rule (aula-engine/cloud).
  external: ["node:*", "cloudflare:*", "*.wasm"],
  define: {
    CARD_HTML: JSON.stringify(card),
    AULA_VERSION: JSON.stringify(aulaVersion),
    AULA_CLOUD_VERSION: JSON.stringify(cloudVersion),
    AULA_COMMIT_SHA: JSON.stringify(
      execFileSync("git", ["rev-parse", "HEAD"], { cwd: PACKAGE, encoding: "utf8" }).trim(),
    ),
    APP_SCRIPT: JSON.stringify(builtName("src/main.tsx")),
    APP_STYLE: JSON.stringify(builtName("app.css")),
    AULA_FAVICON: JSON.stringify(faviconLink(mark)),
  },
  logLevel: "warning",
  metafile: true,
});
await esbuild.stop();
// The core wasm file of the cloud component, imported by the Worker (aula-engine/src/cloud/worker.ts).
// Wrangler bundles it from dist/generated/ as a compiled module.
mkdirSync(join(DIST, "generated"), { recursive: true });
const CLOUD_WASM = "aula-cloud.core.wasm";
cpSync(join(PACKAGE, "../aula-engine/src/cloud/generated", CLOUD_WASM), join(DIST, "generated", CLOUD_WASM));

// The web app and the licenses of the packages that it inlines, from aula-cloud-client.
cpSync(join(CLIENT, "app"), join(DIST, "public/app"), { recursive: true });
rmSync(join(DIST, "public/app/.vite"), { recursive: true });
// Cloudflare serves these files with no run of the Worker, with the headers of _headers. The name of
// each file has a hash of its content, so a browser keeps it. Each file has its own rule: a rule for
// `/app/*` also sets its headers on the 404 of an unknown file, which a browser must not keep.
// Cloudflare reads 100 rules at most.
const headers = async (file: string): Promise<string> =>
  [["Cache-Control", (await cloud()).cacheControl(file, false)], ...ISOLATION]
    .map(([name, value]) => `  ${name ?? ""}: ${value ?? ""}\n`)
    .join("");
const appFiles = readdirSync(join(DIST, "public/app"), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(join(DIST, "public"), join(entry.parentPath, entry.name)));
const rules = await Promise.all(appFiles.map(async (file) => `/${file}\n${await headers(file)}`));
writeFileSync(join(DIST, "public/_headers"), rules.join(""));
cpSync(join(CLIENT, "licenses"), join(DIST, "licenses"), { recursive: true });
mkdirSync(join(DIST, "licenses"), { recursive: true });
// The licenses of the Rust crates in the wasm of the cloud component that the Worker ships: it
// has no third-party data (no eSpeak NG, no tagger, no font).
cpSync(
  join(PACKAGE, "../aula-engine/src/generated/rust-crates-LICENSES.txt"),
  join(DIST, "licenses", "rust-crates-LICENSES.txt"),
);

// The packages that the Worker inlines, from its inputs.
const inlined = new Map<string, string>();
for (const input of Object.keys(worker.metafile.inputs)) {
  const match = /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match?.[1] != null && match[2] != null) inlined.set(match[2], join(PACKAGE, match[1], match[2]));
}
for (const [name, folder] of inlined) {
  const file = readdirSync(folder).find((one) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(one));
  const out = join(DIST, "licenses", `${name.replace(/^@/, "").replace("/", "-")}-LICENSE.txt`);
  if (file != null) {
    cpSync(join(folder, file), out);
    continue;
  }
  const inlinedManifest: unknown = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const license: unknown = Reflect.get(Object(inlinedManifest), "license");
  if (typeof license !== "string") throw new Error(`the build inlines ${name}, which has no license file or field`);
  writeFileSync(
    out,
    `${name} ${String(Reflect.get(Object(inlinedManifest), "version"))}: ${license} (the package has no license file)\n`,
  );
}
