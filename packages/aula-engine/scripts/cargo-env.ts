// The environment of the cargo commands of this repository's scripts (#982): `pnpm install` and
// `pnpm build:engine` (engine-build.ts), `pnpm test` and `pnpm check:static`.
// Outside CI, when `sccache` is on the PATH, rustc runs through it, with one cache for all the
// worktrees of the machine (~/.cache/aula/sccache). A new worktree then takes the compiled
// crates from the cache. Each worktree keeps its own `target/`: Cargo decides that a crate is
// up to date from the times of its files, so a target folder that two worktrees share would
// compile the crates again, or reuse a build of the other branch. sccache keys each crate by
// the bytes of its inputs.
// `SCCACHE_BASEDIRS` removes the root of the worktree from the paths before sccache hashes
// them, so two worktrees give the same keys. sccache reads it when its server starts, so each
// worktree has its own server, at its own socket. A server stops after 10 minutes with no work.
// CI and a RUSTC_WRAPPER that is already set are not changed.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** The variables to add to `env`, the environment of a cargo command run in the checkout at
 * `root`. */
export function cargoEnv(root: string, env: NodeJS.ProcessEnv): Record<string, string> {
  if ((env["CI"] ?? "") !== "" || (env["RUSTC_WRAPPER"] ?? "") !== "") return {};
  if (spawnSync("sccache", ["--version"], { stdio: "ignore" }).status !== 0) return {};
  const dir = resolve(root);
  const id = createHash("sha256").update(dir).digest("hex").slice(0, 12);
  return {
    RUSTC_WRAPPER: "sccache",
    SCCACHE_DIR: join(homedir(), ".cache", "aula", "sccache"),
    SCCACHE_BASEDIRS: dir,
    SCCACHE_SERVER_UDS: join(tmpdir(), `aula-sccache-${id}.sock`),
  };
}
