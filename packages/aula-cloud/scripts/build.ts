// `pnpm build` (after the build of aula-cloud-worker, which writes the Worker into dist/): bundles
// the command `aula-cloud` (src/main.ts) into dist/cli.js, for Node, and writes the license file of
// each package that it inlines into dist/licenses/. It writes the JSON schema of aula-cloud.jsonc
// (src/parsers.ts) to install-schema.json, and the published manifest (package.publish.json, which
// `prepack` puts in place of package.json): package.json with no script and no development
// dependency.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { inlinedPackages } from "aula-engine/npm-licenses";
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

// The license of each package that the command inlines.
mkdirSync(join(DIST, "licenses"), { recursive: true });
for (const { name, license } of inlinedPackages(PACKAGE, Object.keys(cli.metafile.inputs))) {
  writeFileSync(join(DIST, "licenses", `${name.replace(/^@/, "").replace("/", "-")}-LICENSE.txt`), license);
}

const manifest: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
const published = Object.fromEntries(
  Object.entries(Object(manifest)).filter(([key]) => key !== "scripts" && key !== "devDependencies"),
);
writeFileSync(join(PACKAGE, "package.publish.json"), `${JSON.stringify(published, null, 2)}\n`);
