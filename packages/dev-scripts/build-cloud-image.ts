// `pnpm build:cloud-image`: makes the Docker image `aula-cloud` of this checkout
// (crates/aula-cloud-server/Dockerfile). `pnpm build:cloud-server` builds the static server first (in CI, the
// job `program` does). Then this file builds the web app, puts the two in target/cloud-image/, and builds the
// image from that folder. app.json has what the server says of the web app: its version, its commit, the HTML
// document of its pages and of its messages, and the HTML of the cards
// (crates/aula-cloud-server/src/web_app.rs).
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { faviconLink } from "aula-engine/mark";
import { PAGE_STYLE } from "aula-engine/page-tokens";
import { MODE_SCRIPT } from "aula-cloud-client/appearance";
import { KUMO_BODY } from "aula-ui/kumo";

import { SERVER_TARGET } from "./program-target.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const context = path.join(root, "target/cloud-image");

function run(command: string, args: readonly string[]): void {
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (error != null) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

/** The text at `keys` of a JSON file of this checkout. */
function textOf(file: string, ...keys: readonly string[]): string {
  let value: unknown = JSON.parse(readFileSync(path.join(root, file), "utf8"));
  for (const key of keys) value = Reflect.get(Object(value), key);
  if (typeof value !== "string") throw new Error(`${file} has no ${keys.join(" ")}`);
  return value;
}

const manifest = "packages/aula-cloud-client/dist/app/.vite/manifest.json";

/** The HTML document with `body`. The mode of the page is there before the first paint. `title` and `scripts` are in the
 * head. */
function htmlDocument(title: string, scripts: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${title}
${faviconLink(readFileSync(fileURLToPath(import.meta.resolve("aula-engine/mark.svg")), "utf8"))}
<style id="aula-page-style">${PAGE_STYLE}</style>
<script>${MODE_SCRIPT}</script>
<link rel="stylesheet" href="/app/${textOf(manifest, "app.css", "file")}">
${scripts}</head>
<body class="bg-kumo-base font-app ${KUMO_BODY}">
${body}
</body>
</html>
`;
}

/** The HTML of the first load of a page. The server puts the title and the description of the page at
 * `<!--head-->`, and its JSON at `<!--page-->`. */
const pageDocument = (): string =>
  htmlDocument(
    "<!--head-->",
    `<script type="module" src="/app/${textOf(manifest, "src/main.tsx", "file")}"></script>\n`,
    `<script data-page="app" type="application/json"><!--page--></script>\n<div id="app"></div>`,
  );

/** The HTML of a page with one message and no React. The server puts the text at `<!--message-->`. */
const messageDocument = (): string =>
  htmlDocument(
    "<title>aula-cloud</title>",
    "",
    `<p class="p-6 text-[14px] leading-5 wrap-anywhere text-kumo-default"><!--message--></p>`,
  );

run("pnpm", ["--filter", "aula-cloud-client", "build"]);
rmSync(context, { recursive: true, force: true });
mkdirSync(context, { recursive: true });
copyFileSync(
  path.join(root, "target", SERVER_TARGET, "release/aula-cloud-server"),
  path.join(context, "aula-cloud-server"),
);
cpSync(path.join(root, "packages/aula-cloud-client/dist/app"), path.join(context, "app"), {
  recursive: true,
  // The manifest of Vite is not a file of the web app.
  filter: (file) => path.basename(file) !== ".vite",
});
// The license texts of the packages that the web app inlines.
cpSync(path.join(root, "packages/aula-cloud-client/dist/licenses"), path.join(context, "licenses"), {
  recursive: true,
});
const about = {
  version: textOf("packages/aula/package.json", "version"),
  commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  document: pageDocument(),
  message: messageDocument(),
  card: readFileSync(path.join(root, "packages/aula-cloud-client/dist/card.html"), "utf8"),
};
writeFileSync(path.join(context, "app.json"), JSON.stringify(about));
run("docker", ["build", "--tag", "aula-cloud", "--file", "crates/aula-cloud-server/Dockerfile", context]);
