// The HTML documents of the server of aula-cloud, for the web app of dist/app/ (`pnpm build`).
import { readFileSync } from "node:fs";

import { KUMO_BODY } from "aula-ui/kumo";
import { faviconLink } from "aula-ui/mark";
import { PAGE_STYLE } from "aula-ui/page-tokens";

import { MODE_SCRIPT } from "../src/appearance.ts";

/** The name of the built file of `source`, from Vite's manifest. */
function builtFile(source: string): string {
  const manifest: Record<string, { file: string }> = JSON.parse(
    readFileSync(new URL("../dist/app/.vite/manifest.json", import.meta.url), "utf8"),
  );
  const built = manifest[source];
  if (built == null) throw new Error(`the web app has no file of ${source}`);
  return built.file;
}

/** The HTML document with `body`, which is in `language`. The mode of the page is there before the first paint. `title` and `scripts` are in the
 * head. */
function htmlDocument(language: string, title: string, scripts: string, body: string): string {
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${title}
${faviconLink(readFileSync(new URL(import.meta.resolve("aula-ui/mark.svg")), "utf8"))}
<style id="aula-page-style">${PAGE_STYLE}</style>
<script>${MODE_SCRIPT}</script>
<link rel="stylesheet" href="/app/${builtFile("app.css")}">
${scripts}</head>
<body class="bg-kumo-base font-app text-kumo-default ${KUMO_BODY}">
${body}
</body>
</html>
`;
}

/** The HTML of the first load of a page. The server puts the language of the page at `<!--language-->`, the title and the description of the page at
 * `<!--head-->`, and its JSON at `<!--page-->`. */
export const pageDocument = (): string =>
  htmlDocument(
    "<!--language-->",
    "<!--head-->",
    `<script type="module" src="/app/${builtFile("src/main.tsx")}"></script>\n`,
    `<script data-page="app" type="application/json"><!--page--></script>\n<div id="app"></div>`,
  );

/** The HTML of a page with one message and no React. The server puts the text at `<!--message-->`. */
export const messageDocument = (): string =>
  htmlDocument(
    "en",
    "<title>aula-cloud</title>",
    "",
    `<p class="p-6 text-[14px] leading-5 wrap-anywhere text-kumo-default"><!--message--></p>`,
  );
