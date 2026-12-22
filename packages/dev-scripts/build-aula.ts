// `pnpm build:aula`: makes the aula program of this checkout, `target/aula`. `pnpm aula`, the
// tests, the benchmarks and the scripts run this file. Run the command again after a change of a crate,
// of the player or of the JavaScript of aula.
import { spawnSync } from "node:child_process";
import { copyFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PROGRAM } from "../aula-cli/scripts/program-file.ts";
import { cargoEnv } from "../aula-engine/scripts/cargo-env.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
for (const [command, args] of [
  ["pnpm", ["--silent", "build:bare"]],
  ["cargo", ["build", "--release", "--locked", "-p", "aula-cli"]],
] as const) {
  const env = { ...process.env, ...cargoEnv(root, process.env) };
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: "inherit", env });
  if (error != null) throw error;
  if (status !== 0) process.exit(status ?? 1);
}
rmSync(PROGRAM, { force: true });
copyFileSync(new URL("../../target/release/aula", import.meta.url), PROGRAM);
