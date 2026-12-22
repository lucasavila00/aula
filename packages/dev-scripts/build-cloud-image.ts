// `pnpm build:cloud-image`: makes the Docker image `aula-cloud` of this checkout
// (crates/aula-cloud-server/Dockerfile). It builds the web app and the static server, puts the two in
// target/cloud-image/, and builds the image from that folder.
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
run("docker", ["build", "--tag", "aula-cloud", "--file", "crates/aula-cloud-server/Dockerfile", context]);
