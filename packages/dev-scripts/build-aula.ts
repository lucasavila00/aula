// `pnpm build:aula`: makes the aula program of this checkout, `target/aula`, and the TypeScript that it starts,
// `target/typescript` (packages/aula-cli/scripts/typescript.ts). `pnpm aula`, the tests, the
// benchmarks and the scripts run this file, and a release has it. Run the command again after a change of
// a crate, of the player or of the JavaScript of aula.
//
// The program has the bytecode of its JavaScript, so a command does not compile the JavaScript when it starts.
// `aula-compile` (crates/aula-cli/examples) makes it with the V8 of the target: V8 takes only the bytecode of its own library, and
// that library is another one for each target. So the computer must start a program of the target. Linux cannot do it
// for macOS: that program has no bytecode, and it compiles its JavaScript at each start.
//
// `pnpm build:aula <target>` builds it for that target of cargo and leaves it in `target/<target>/release/`
// (pack-program.sh). On Linux, cargo-zigbuild and Zig build and sign the program for macOS
// (.github/actions/macos-linker). The linker reads the names of the functions of each library of macOS: Zig
// has those of libSystem, and crates/aula-cli/macos-sdk has those of the frameworks. We write that folder; it
// has nothing from the SDK of Apple, whose licence permits its use only on a Mac. When a crate calls a new
// function of a framework, the linker says `undefined symbol`: add the name to the file of the framework.
import { spawnSync } from "node:child_process";
import { copyFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PROGRAM } from "../aula-cli/scripts/program-file.ts";
import { writeTypescript } from "../aula-cli/scripts/typescript.ts";
import { PROGRAM_TARGET } from "./program-target.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const target = process.argv[2] ?? PROGRAM_TARGET;
const cross = target === "aarch64-apple-darwin" && process.platform !== "darwin";
const env = cross ? { ...process.env, SDKROOT: path.join(root, "crates/aula-cli/macos-sdk") } : process.env;
const crate = ["--release", "--locked", "-p", "aula-cli", "--target", target];
const module = path.join(root, "crates/aula-cli/dist/dist/src/run.js");
const commands: readonly (readonly [string, readonly string[]])[] = [
  ["pnpm", ["--silent", "build:bare"]],
  ...(cross ? [] : [["cargo", ["run", ...crate, "--example", "aula-compile", "--", module]] as const]),
  ["cargo", [cross ? "zigbuild" : "build", ...crate]],
];
for (const [command, args] of commands) {
  const { status, error } = spawnSync(command, args, { cwd: root, env, stdio: "inherit" });
  if (error != null) throw error;
  if (status !== 0) process.exit(status ?? 1);
}
if (target === PROGRAM_TARGET) {
  // A new file: the old one can be running.
  rmSync(PROGRAM, { force: true });
  copyFileSync(path.join(root, "target", target, "release/aula"), PROGRAM);
  writeTypescript(`${process.platform}-${process.arch}`, path.dirname(PROGRAM));
}
