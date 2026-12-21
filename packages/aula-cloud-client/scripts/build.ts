// `pnpm build`: builds the web app (src/main.tsx) with Vite into dist/app/ (`app-<hash>.js`, its
// chunks, `app-<hash>.css`, the manifest with the two names, and the licenses of the packages that
// it inlines in dist/licenses/), then bundles the view of the tool show (src/card.html with
// src/card.ts inside) into dist/card.html, which the Worker gets as the constant CARD_HTML
// (src/show.ts of aula-cloud-worker). Both carry the one Tailwind build of the repository (#2156):
// dist/app/app-<hash>.css is a copy of it, and card.html inlines its exact text. A package with no
// license file gets a note of its license field; a package with neither stops the build.
// aula-cloud-worker's build copies this output into the dist/ of @beff/aula-cloud.
import { readFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { faviconLink } from "aula-engine/mark";
import * as esbuild from "esbuild-wasm";
import { build } from "vite";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
await build({ root: PACKAGE, configFile: join(PACKAGE, "vite.config.ts"), logLevel: "warn" });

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
await esbuild.stop();
const script = card.outputFiles[0]?.text.replaceAll("</script", "<\\/script") ?? "";
const style = readFileSync(join(PACKAGE, "../aula-ui/generated/app.css"), "utf8");
const page = readFileSync(join(PACKAGE, "src/card.html"), "utf8");
for (const marker of ["<!-- CARD_FAVICON -->", "/* CARD_STYLE */", "/* CARD_SCRIPT */"]) {
  if (!page.includes(marker)) throw new Error(`src/card.html has no ${marker}`);
}
const mark = readFileSync(fileURLToPath(import.meta.resolve("aula-engine/mark.svg")), "utf8");
writeFileSync(
  join(DIST, "card.html"),
  page
    .replace("<!-- CARD_FAVICON -->", () => faviconLink(mark))
    .replace("/* CARD_STYLE */", () => style)
    .replace("/* CARD_SCRIPT */", () => script),
);
