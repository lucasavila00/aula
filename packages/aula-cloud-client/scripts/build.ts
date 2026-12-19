// `pnpm build`: bundles the web app (src/main.tsx) into dist/app/: app.js, its chunks and app.css,
// which the project serves as static assets at /app/, and the view of the tool show (src/card.html
// with src/card.ts inside) into dist/card.html, which the Worker gets as the constant CARD_HTML
// (src/show.ts of aula-cloud-worker). The license file of each package that the bundles inline
// goes into dist/licenses/. A package with no license file gets a note of its license field; a
// package with neither stops the build. aula-cloud-worker's build copies this output into the dist/ of @beff/aula-cloud.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { compileWebCss } from "aula-engine/web";
import * as esbuild from "esbuild-wasm";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
// The view of show: one HTML file with its script inside, since it can load nothing.
const card = await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: ["src/card.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2024",
  minify: true,
  logLevel: "warning",
  metafile: true,
});
const script = card.outputFiles[0]?.text.replaceAll("</script", "<\\/script") ?? "";
const page = readFileSync(join(PACKAGE, "src/card.html"), "utf8");
if (!page.includes("/* CARD_SCRIPT */")) throw new Error("src/card.html has no /* CARD_SCRIPT */");
writeFileSync(
  join(DIST, "card.html"),
  page.replace("/* CARD_SCRIPT */", () => script),
);

const app = await esbuild.build({
  absWorkingDir: PACKAGE,
  entryPoints: { app: "src/main.tsx" },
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

// The one stylesheet of the web app: Tailwind from src/app.css, with Kumo's components and the
// pages' classes.
mkdirSync(join(DIST, "app"), { recursive: true });
writeFileSync(join(DIST, "app", "app.css"), await compileWebCss(join(PACKAGE, "src/app.css"), { root: PACKAGE }));

// The packages that the bundles inline, from their inputs.
const inlined = new Map<string, string>();
for (const input of [...Object.keys(card.metafile.inputs), ...Object.keys(app.metafile.inputs)]) {
  const match = /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match?.[1] != null && match[2] != null) inlined.set(match[2], join(PACKAGE, match[1], match[2]));
}
if (inlined.size > 0) mkdirSync(join(DIST, "licenses"), { recursive: true });
for (const [name, folder] of inlined) {
  const file = readdirSync(folder).find((one) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(one));
  const out = join(DIST, "licenses", `${name.replace(/^@/, "").replace("/", "-")}-LICENSE.txt`);
  if (file != null) {
    cpSync(join(folder, file), out);
    continue;
  }
  const manifest: unknown = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const license: unknown = Reflect.get(Object(manifest), "license");
  if (typeof license !== "string") throw new Error(`the client inlines ${name}, which has no license file or field`);
  writeFileSync(
    out,
    `${name} ${String(Reflect.get(Object(manifest), "version"))}: ${license} (the package has no license file)\n`,
  );
}
