// Writes `.cargo/sccache.toml`, which `.cargo/config.toml` includes: with it, each cargo command in the
// checkout runs rustc through sccache, with one cache for all the worktrees of the machine
// (~/.cache/aula/sccache). A new worktree then takes the compiled crates from the cache. `pnpm install`
// and `pnpm build:engine` write the file (engine-build.ts), and Git ignores it. In CI, and on a machine
// with no sccache, there is no file: cargo runs rustc directly.
// Each worktree keeps its own `target/`: Cargo decides that a crate is up to date from the times of its
// files, so a target folder that two worktrees share would compile the crates again, or reuse a build of
// the other branch. sccache keys each crate by the bytes of its inputs.
// `SCCACHE_BASEDIRS` removes the root of the worktree from the paths before sccache hashes them, so two
// worktrees give the same keys. sccache reads it when its server starts, so each worktree has its own
// server, at its own socket. A server stops after 10 minutes with no work.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** Writes the file of the checkout at `root`, or removes it when cargo must not use sccache. */
export function writeSccacheConfig(root: string, env: NodeJS.ProcessEnv): void {
  const file = join(root, ".cargo", "sccache.toml");
  const installed = spawnSync("sccache", ["--version"], { stdio: "ignore" }).status === 0;
  if ((env["CI"] ?? "") !== "" || !installed) {
    rmSync(file, { force: true });
    return;
  }
  const dir = resolve(root);
  const id = createHash("sha256").update(dir).digest("hex").slice(0, 12);
  const name = `aula-sccache-${id}.sock`;
  // The path of a socket has at most 104 bytes on macOS and 108 on Linux. In a script of pnpm, the temporary folder is
  // in the package, so a checkout with a long path uses `/tmp`. sccache makes one more socket in `TMPDIR` when its server starts.
  const long = Buffer.byteLength(join(tmpdir(), name)) > 100;
  const lines = [
    "# Written by packages/aula-engine/scripts/sccache-config.ts. Do not edit: `pnpm install` replaces it.",
    "[build]",
    'rustc-wrapper = "sccache"',
    "",
    "[env]",
    `SCCACHE_DIR = ${JSON.stringify(join(homedir(), ".cache", "aula", "sccache"))}`,
    `SCCACHE_BASEDIRS = ${JSON.stringify(dir)}`,
    `SCCACHE_SERVER_UDS = ${JSON.stringify(join(long ? "/tmp" : tmpdir(), name))}`,
    ...(long ? ['TMPDIR = { value = "/tmp", force = true }'] : []),
    "",
  ];
  writeFileSync(file, lines.join("\n"));
}
