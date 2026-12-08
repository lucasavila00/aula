// The Cargo target folder of the builds, tests and checks of this repository (#982). All the
// worktrees of a machine share one folder, ~/.cache/aula/cargo-target, so a new worktree does
// not compile the crates again. CI keeps `target/` in the checkout, which its Rust cache saves.
// A CARGO_TARGET_DIR that is already set wins.
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** The absolute target folder for the checkout at `root`. */
export function cargoTargetDir(root: string): string {
  const set = process.env["CARGO_TARGET_DIR"] ?? "";
  if (set !== "") return resolve(root, set);
  if ((process.env["CI"] ?? "") !== "") return join(root, "target");
  return join(homedir(), ".cache", "aula", "cargo-target");
}
