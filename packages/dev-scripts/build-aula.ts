// `pnpm build:aula`: makes the aula program of this checkout, `target/aula`. `pnpm aula`, the tests, the
// benchmarks and the scripts run this file, and a release has it. Run the command again after a change of
// a crate, of the player or of the JavaScript of aula.
import { spawnSync } from "node:child_process";
import { copyFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PROGRAM } from "../aula-cli/scripts/program-file.ts";
import { cargoEnv } from "../aula-engine/scripts/cargo-env.ts";
import { PROGRAM_TARGET, TARGET_ARGS } from "./program-target.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const env = {
  ...process.env,
  ...cargoEnv(root, process.env),
  // The oldest macOS of the program: that of the library of V8. Linux does not read it.
  MACOSX_DEPLOYMENT_TARGET: "13.0",
};
for (const [command, args] of [
  ["pnpm", ["--silent", "build:bare"]],
  ["cargo", ["build", "--release", "--locked", "-p", "aula-cli", ...TARGET_ARGS]],
] as const) {
  const { status, error } = spawnSync(command, args, { cwd: root, stdio: "inherit", env });
  if (error != null) throw error;
  if (status !== 0) process.exit(status ?? 1);
}
// A new file: the old one can be running.
rmSync(PROGRAM, { force: true });
copyFileSync(path.join(root, "target", PROGRAM_TARGET ?? "", "release/aula"), PROGRAM);
