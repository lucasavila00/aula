// `pnpm build` (after the build of aula-cloud-worker, which writes the Worker into dist/): bundles
// the command `aula-cloud` (src/main.ts) into dist/cli.js, for Node, and writes the license file of
// each package that it inlines into dist/licenses/. It writes the JSON schema of aula-cloud.jsonc
// (src/parsers.ts) to install-schema.json, and the published manifest (package.publish.json, which
// `prepack` puts in place of package.json): package.json with no script and no development
// dependency.
import { cpSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

import { Parsers } from "../src/parsers.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

// The command of an install: it reads wrangler.base.jsonc of the package.
const cli = await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: ["src/main.ts"],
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
writeFileSync(join(PACKAGE, "install-schema.json"), `${JSON.stringify(Parsers.InstallSettings.schema(), null, 2)}\n`);

// The license of each package that the command inlines, from its inputs. A package with no license
// file gets a note of its license field; a package with neither stops the build.
const inlined = new Map<string, string>();
for (const input of Object.keys(cli.metafile.inputs)) {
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

const manifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
const published = Object.fromEntries(
  Object.entries(Object(manifest)).filter(([key]) => key !== "scripts" && key !== "devDependencies"),
);
writeFileSync(join(PACKAGE, "package.publish.json"), `${JSON.stringify(published, null, 2)}\n`);
