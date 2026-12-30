// `pnpm build:cloud-images`: makes the two Docker images of aula-cloud of this checkout, `aula-cloud-bff` and
// `aula-cloud-git-build` (the `Dockerfile` in the folder of each crate). `pnpm build:cloud-servers` builds the static
// servers first (in CI, the job `cloud-servers` does). Then this file builds the web app, puts what each image has in
// target/cloud-images/<image>/, and builds each image from its folder. app.json has what the frontend server says of the
// web app: its version, its commit, the HTML document of its pages and of its messages, and the HTML of the cards
// (crates/aula-cloud-bff/src/web_app.rs).
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { faviconLink } from "aula-ui/mark";
import { PAGE_STYLE } from "aula-ui/page-tokens";
import { MODE_SCRIPT } from "aula-cloud-client/appearance";
import { KUMO_BODY } from "aula-ui/kumo";

import { SERVER_TARGET } from "./program-target.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const BFF = "aula-cloud-bff";
const GIT_BUILD = "aula-cloud-git-build";
const contexts = path.join(root, "target/cloud-images");
const context = path.join(contexts, BFF);

function run(command: string, args: readonly string[]): void {
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (error != null) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

/** The text at `keys` of the JSON file `file`. */
function textOf(file: string, ...keys: readonly string[]): string {
  let value: unknown = JSON.parse(readFileSync(file, "utf8"));
  for (const key of keys) value = Reflect.get(Object(value), key);
  if (typeof value !== "string") throw new Error(`${file} has no ${keys.join(" ")}`);
  return value;
}

/** The folder of the built web app and card. */
const client = path.dirname(fileURLToPath(import.meta.resolve("aula-cloud-client/card.html")));
const manifest = path.join(client, "app/.vite/manifest.json");

/** The HTML document with `body`. The mode of the page is there before the first paint. `title` and `scripts` are in the
 * head. */
function htmlDocument(title: string, scripts: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${title}
${faviconLink(readFileSync(fileURLToPath(import.meta.resolve("aula-ui/mark.svg")), "utf8"))}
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
rmSync(contexts, { recursive: true, force: true });
for (const image of [BFF, GIT_BUILD]) {
  mkdirSync(path.join(contexts, image), { recursive: true });
  copyFileSync(path.join(root, "target", SERVER_TARGET, "release", image), path.join(contexts, image, image));
}
cpSync(path.join(client, "app"), path.join(context, "app"), {
  recursive: true,
  // The manifest of Vite is not a file of the web app.
  filter: (file) => path.basename(file) !== ".vite",
});
// The bucket of an install has the files of each release, so a name must never get other bytes (ADR 44).
for (const file of readdirSync(path.join(context, "app"), { recursive: true, withFileTypes: true }))
  if (file.isFile() && !/-[0-9a-f]{8}\.\w+$/.test(file.name))
    throw new Error(`the web app file ${file.name} has no hash in its name`);
// The license texts of the packages that the web app inlines.
cpSync(path.join(client, "licenses"), path.join(context, "licenses"), {
  recursive: true,
});
const about = {
  version: textOf(findPackageJSON("@beff/aula", import.meta.url) ?? "", "version"),
  commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  document: pageDocument(),
  message: messageDocument(),
  card: readFileSync(path.join(client, "card.html"), "utf8"),
};
writeFileSync(path.join(context, "app.json"), JSON.stringify(about));
for (const image of [BFF, GIT_BUILD])
  run("docker", ["build", "--tag", image, "--file", `crates/${image}/Dockerfile`, path.join(contexts, image)]);
