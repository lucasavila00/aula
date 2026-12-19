// `pnpm build`: bundles the Worker (src/index.ts and its dependencies) into one file,
// dist/worker.js, that `wrangler dev` and `wrangler deploy` run as it is. It copies the web app
// (../aula-cloud-client/dist/app/) into dist/app/, which the project serves as static assets at
// /app/, and embeds the view of the tool show (../aula-cloud-client/dist/card.html) as the
// constant CARD_HTML (src/show.ts). The license file of each package that the bundles inline goes
// into dist/licenses/: the client's licenses are copied here, and the license of each package
// that the Worker inlines is written here. A package with no license file gets a note of its
// license field; a package with neither stops the build. `@beff/aula-cloud` ships both (its
// scripts/build.ts copies them).
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const CLIENT = join(PACKAGE, "../aula-cloud-client/dist");
const DIST = join(PACKAGE, "dist");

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
  // The modules of workerd: nodejs_compat (wrangler.jsonc of the project) gives node:*.
  external: ["node:*", "cloudflare:*"],
  define: { CARD_HTML: JSON.stringify(card) },
  logLevel: "warning",
  metafile: true,
});
await esbuild.stop();

// The web app and the licenses of the packages that it inlines, from aula-cloud-client.
cpSync(join(CLIENT, "app"), join(DIST, "app"), { recursive: true });
cpSync(join(CLIENT, "licenses"), join(DIST, "licenses"), { recursive: true });
mkdirSync(join(DIST, "licenses"), { recursive: true });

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
  const manifest: unknown = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const license: unknown = Reflect.get(Object(manifest), "license");
  if (typeof license !== "string") throw new Error(`the Worker inlines ${name}, which has no license file or field`);
  writeFileSync(
    out,
    `${name} ${String(Reflect.get(Object(manifest), "version"))}: ${license} (the package has no license file)\n`,
  );
}
