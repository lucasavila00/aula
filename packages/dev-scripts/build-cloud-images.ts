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

import { messageDocument, pageDocument } from "aula-cloud-client/documents";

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

/** The folder of the built web app and card. */
const client = path.dirname(fileURLToPath(import.meta.resolve("aula-cloud-client/card.html")));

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
const { version }: { version: string } = JSON.parse(
  readFileSync(findPackageJSON("@beff/aula", import.meta.url) ?? "", "utf8"),
);
const about = {
  version,
  commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  document: pageDocument(),
  message: messageDocument(),
  card: readFileSync(path.join(client, "card.html"), "utf8"),
};
writeFileSync(path.join(context, "app.json"), JSON.stringify(about));
for (const image of [BFF, GIT_BUILD])
  run("docker", ["build", "--tag", image, "--file", `crates/${image}/Dockerfile`, path.join(contexts, image)]);
