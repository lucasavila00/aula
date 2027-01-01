// `pnpm build`: builds the web app (src/main.tsx) with Vite into dist/app/ (`app-<hash>.js`, its
// chunks, `app-<hash>.css`, the manifest with the two names, and the licenses of the packages that
// it inlines in dist/licenses/), then bundles the view of the tool show (src/card.html with
// src/card.ts inside) into dist/card.html, which the server gives
// the chat, and adds the licenses of its packages. Both have the same stylesheet: dist/app/app-<hash>.css,
// and the `<style>` of card.html.
// `pnpm build:cloud-images` puts this output in the image of the frontend server.
import { readFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { faviconLink } from "aula-ui/mark";
import { stylesheet } from "aula-ui/stylesheet";
import * as rolldown from "rolldown";
import { build } from "vite";

import { CLASSES } from "../classes.ts";
import { CARD_CLASS } from "../src/card-view.ts";
import { writeLicenses } from "./licenses.ts";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
await build({ root: PACKAGE, configFile: join(PACKAGE, "vite.config.ts"), logLevel: "warn" });

// The view of show: one HTML file with its script inside, since it can load nothing.
const {
  output: [card],
} = await rolldown.build({
  input: join(PACKAGE, "src/card.ts"),
  platform: "browser",
  transform: { target: "es2024" },
  write: false,
  output: { format: "esm", minify: true, codeSplitting: false },
});
writeLicenses("/", card.moduleIds);
const script = card.code.replaceAll("</script", "<\\/script");
const style = await stylesheet(CLASSES);
const page = readFileSync(join(PACKAGE, "src/card.html"), "utf8");
for (const marker of ["<!-- CARD_FAVICON -->", "CARD_CLASS", "/* CARD_STYLE */", "/* CARD_SCRIPT */"]) {
  if (!page.includes(marker)) throw new Error(`src/card.html has no ${marker}`);
}
const mark = readFileSync(fileURLToPath(import.meta.resolve("aula-ui/mark.svg")), "utf8");
writeFileSync(
  join(DIST, "card.html"),
  page
    .replace("<!-- CARD_FAVICON -->", () => faviconLink(mark))
    .replace("CARD_CLASS", CARD_CLASS)
    .replace("/* CARD_STYLE */", () => style)
    .replace("/* CARD_SCRIPT */", () => script),
);
