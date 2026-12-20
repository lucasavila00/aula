// `pnpm build`: writes dist/ of @beff/aula-cloud, the published package, which has no build of
// its own. It bundles the Worker (src/index.ts and its dependencies) into one ES module,
// dist/worker.js, with node:* and cloudflare:* external: the Wrangler of an install bundles it
// again from node_modules. It writes in the version of @beff/aula as AULA_VERSION (behind.ts), and
// embeds the view of
// the tool show (../aula-cloud-client/dist/card.html) as the constant CARD_HTML (src/show.ts). It copies the web app (../aula-cloud-client/dist/app/) into
// dist/public/app/: the static assets of an install, served at /app/. The license file of each
// package that the bundles inline goes into dist/licenses/: the client's licenses are copied, and
// the license of each package that the Worker inlines is written. A package with no license file
// gets a note of its license field; a package with neither stops the build. It bundles the command
// `aula-cloud` (cli/main.ts) into dist/cli.js, for Node, and writes the JSON schema of
// aula-cloud.jsonc (cli/parsers.ts) to install-schema.json of @beff/aula-cloud. Last, it puts the
// repository's LICENSE at the root of @beff/aula-cloud: npm packs it there.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

import { Parsers } from "../cli/parsers.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const CLIENT = join(PACKAGE, "../aula-cloud-client/dist");
const PUBLISHED = join(PACKAGE, "../aula-cloud");
const DIST = join(PUBLISHED, "dist");
const aulaManifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "../aula/package.json"), "utf8"));
const aulaVersion: unknown = Reflect.get(Object(aulaManifest), "version");
if (typeof aulaVersion !== "string") throw new Error("the package.json of @beff/aula has no version");

rmSync(DIST, { recursive: true, force: true });
const card = readFileSync(join(CLIENT, "card.html"), "utf8");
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
  // engine wasm files stay as imports next to dist/worker.js: Wrangler compiles each to a
  // WebAssembly.Module with its CompiledWasm rule (aula-engine/worker).
  external: ["node:*", "cloudflare:*", "*.wasm"],
  define: {
    CARD_HTML: JSON.stringify(card),
    AULA_VERSION: JSON.stringify(aulaVersion),
  },
  logLevel: "warning",
  metafile: true,
});
// The command of an install, for Node: it reads wrangler.base.jsonc of the package.
const cli = await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: ["cli/main.ts"],
  outfile: join(DIST, "cli.js"),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node26",
  // jsonc-parser's main is UMD, with requires that an ES module cannot make: its module field is ESM.
  mainFields: ["module", "main"],
  banner: { js: "#!/usr/bin/env node" },
  logLevel: "warning",
  metafile: true,
});
await esbuild.stop();
writeFileSync(join(PUBLISHED, "install-schema.json"), `${JSON.stringify(Parsers.InstallSettings.schema(), null, 2)}\n`);
// The core wasm files of the engine, imported by the Worker for the diff of two snapshots
// (aula-engine/src/worker.ts). Wrangler bundles them from dist/generated/ as compiled modules.
mkdirSync(join(DIST, "generated"), { recursive: true });
const engineGenerated = join(PACKAGE, "../aula-engine/src/generated");
for (const name of readdirSync(engineGenerated)) {
  if (/^aula\.core\d*\.wasm$/.test(name)) cpSync(join(engineGenerated, name), join(DIST, "generated", name));
}

// The web app and the licenses of the packages that it inlines, from aula-cloud-client.
cpSync(join(CLIENT, "app"), join(DIST, "public/app"), { recursive: true });
cpSync(join(CLIENT, "licenses"), join(DIST, "licenses"), { recursive: true });
mkdirSync(join(DIST, "licenses"), { recursive: true });
// The notices of the third-party code and data in the engine wasm that the Worker ships.
const ENGINE_LICENSES: Record<string, string> = {
  "aula-voice-g2p-NOTICE.txt": "crates/aula-voice-g2p/NOTICE",
  "espeak-ng-COPYING.txt": "crates/aula-voice-g2p/espeak/COPYING",
  "misaki-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-misaki",
  "spacy-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-spacy",
  "spacy-en_core_web_sm-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-en_core_web_sm",
  "skia-pathops-NOTICE.txt": "crates/aula-mobject/NOTICE-skia",
  "fonts-OFL-NunitoSans.txt": "crates/aula-mobject/fonts/OFL.txt",
  "fonts-OFL-JetBrainsMono.txt": "crates/aula-mobject/fonts/OFL-JetBrainsMono.txt",
  "fonts-OFL-NotoSans.txt": "crates/aula-mobject/fonts/OFL-NotoSans.txt",
  "rust-crates-LICENSES.txt": "packages/aula-engine/src/generated/rust-crates-LICENSES.txt",
};
for (const [name, from] of Object.entries(ENGINE_LICENSES)) {
  cpSync(join(PACKAGE, "../../", from), join(DIST, "licenses", name));
}

// The packages that the Worker and the command inline, from their inputs.
const inlined = new Map<string, string>();
for (const input of [...Object.keys(worker.metafile.inputs), ...Object.keys(cli.metafile.inputs)]) {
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

cpSync(join(PACKAGE, "../../LICENSE"), join(PUBLISHED, "LICENSE"));
