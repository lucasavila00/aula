// `pnpm build:cloud-image`: makes the Docker image `aula-cloud` of this checkout
// (crates/aula-cloud-server/Dockerfile). It builds the web app and the static server, puts the two in
// target/cloud-image/, and builds the image from that folder. app.json has what the server says of the web
// app: its versions, its commit, the HTML document of its pages, and the HTML of the cards
// (crates/aula-cloud-server/src/web_app.rs).
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { faviconLink } from "aula-engine/mark";
import { PAGE_STYLE } from "aula-engine/page-tokens";
import { KUMO_BODY } from "aula-ui/kumo";

import { cargoEnv } from "../aula-engine/scripts/cargo-env.ts";
import { PROGRAM_TARGET, TARGET_ARGS } from "./program-target.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const context = path.join(root, "target/cloud-image");

function run(command: string, args: readonly string[]): void {
  const env = { ...process.env, ...cargoEnv(root, process.env) };
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: "inherit", env });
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

/** The HTML of the first load of a page. The server puts the JSON of the page at `<!--page-->`. */
function pageDocument(): string {
  const manifest = "packages/aula-cloud-client/dist/app/.vite/manifest.json";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>aula-cloud</title>
${faviconLink(readFileSync(fileURLToPath(import.meta.resolve("aula-engine/mark.svg")), "utf8"))}
<style id="aula-page-style">${PAGE_STYLE}</style>
<link rel="stylesheet" href="/app/${textOf(manifest, "app.css", "file")}">
<script type="module" src="/app/${textOf(manifest, "src/main.tsx", "file")}"></script>
</head>
<body class="bg-kumo-base font-app ${KUMO_BODY}">
<script data-page="app" type="application/json"><!--page--></script>
<div id="app"></div>
</body>
</html>
`;
}

run("pnpm", ["--filter", "aula-cloud-client", "build"]);
run("cargo", ["build", "--release", "--locked", "-p", "aula-cloud-server", ...TARGET_ARGS]);
rmSync(context, { recursive: true, force: true });
mkdirSync(context, { recursive: true });
copyFileSync(
  path.join(root, "target", PROGRAM_TARGET, "release/aula-cloud-server"),
  path.join(context, "aula-cloud-server"),
);
cpSync(path.join(root, "packages/aula-cloud-client/dist/app"), path.join(context, "app"), {
  recursive: true,
  // The manifest of Vite is not a file of the web app.
  filter: (file) => path.basename(file) !== ".vite",
});
const about = {
  version: textOf("packages/aula-cloud/package.json", "version"),
  aula: textOf("packages/aula/package.json", "version"),
  commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  document: pageDocument(),
  card: readFileSync(path.join(root, "packages/aula-cloud-client/dist/card.html"), "utf8"),
};
writeFileSync(path.join(context, "app.json"), JSON.stringify(about));
run("docker", ["build", "--tag", "aula-cloud", "--file", "crates/aula-cloud-server/Dockerfile", context]);
