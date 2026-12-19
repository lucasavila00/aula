// `pnpm build`: bundles the Worker (src/index.ts and its dependencies) into one file,
// dist/worker.js, that `wrangler dev` and `wrangler deploy` run as it is, and the web app
// (web/main.tsx) into dist/app/: app.js, its chunks and app.css, which the project serves as static
// assets at /app/, and the view of the tool show (web/card.html with web/card.ts inside), which
// the Worker gets as the constant CARD_HTML (src/show.ts). The license file of each package that the bundles inline goes into
// dist/licenses/. A package with no license file gets a
// note of its license field; a package with neither stops the build.
// `@beff/aula-cloud` ships both (its scripts/build.ts copies them).
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { compileWebCss } from "aula-engine/web";
import * as esbuild from "esbuild-wasm";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

rmSync(DIST, { recursive: true, force: true });
// The view of show: one HTML file with its script inside, since it can load nothing.
const card = await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: ["web/card.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2024",
  minify: true,
  logLevel: "warning",
});
const script = card.outputFiles[0]?.text.replaceAll("</script", "<\\/script") ?? "";
const page = readFileSync(join(PACKAGE, "web/card.html"), "utf8");
if (!page.includes("/* CARD_SCRIPT */")) throw new Error("web/card.html has no /* CARD_SCRIPT */");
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
  define: { CARD_HTML: JSON.stringify(page.replace("/* CARD_SCRIPT */", () => script)) },
  logLevel: "warning",
  metafile: true,
});
const app = await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: { app: "web/main.tsx" },
  outdir: join(DIST, "app"),
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "browser",
  target: "es2024",
  jsx: "automatic",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".woff": "file", ".woff2": "file", ".ttf": "file", ".svg": "file", ".png": "file" },
  logLevel: "warning",
  metafile: true,
});
await esbuild.stop();

// The one stylesheet of the web app: Tailwind from web/app.css, with Kumo's components and the
// pages' classes.
mkdirSync(join(DIST, "app"), { recursive: true });
writeFileSync(join(DIST, "app", "app.css"), await compileWebCss(join(PACKAGE, "web/app.css"), { root: PACKAGE }));

// The packages that the bundles inline, from their inputs.
const inlined = new Map<string, string>();
for (const input of [...Object.keys(worker.metafile.inputs), ...Object.keys(app.metafile.inputs)]) {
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
