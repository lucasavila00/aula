// Builds the engine component: crates/lonim-wasm (Rust, wasm32-unknown-unknown) -> a
// WebAssembly component (`jco new`) -> JS + core wasm in src/generated (`jco transpile`),
// with the host imports mapped to src/host.ts. `pnpm build:engine` and the package's
// `prepare` run it; the CLI calls ensureEngine() first, which rebuilds when a crate source is
// newer than the generated module. An installed package has no crates: it ships the built
// component, and ensureEngine() does nothing.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const ROOT = join(PACKAGE, "../..");
const OUT = join(PACKAGE, "src/generated");
const MODULE = join(OUT, "lonim.js");
/** The crates compiled into the component. */
const CRATES = ["core", "diagnostic", "engine", "lottie", "narrate", "project", "wasm"].map((c) =>
  join(ROOT, "crates", `lonim-${c}`),
);

function newest(path: string): number {
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(stat.mtimeMs, ...readdirSync(path).map((name) => newest(join(path, name))));
}

function built(): number {
  try {
    return statSync(MODULE).mtimeMs;
  } catch {
    return 0;
  }
}

/** Builds the component and its JS bindings into src/generated. */
export async function buildEngine(): Promise<void> {
  // jco is a development dependency: only a checkout builds the component.
  const { componentNew, transpile } = await import("@bytecodealliance/jco");
  const cargo = spawnSync(
    "cargo",
    [
      "rustc",
      "--release",
      "--locked",
      "--quiet",
      "--target",
      "wasm32-unknown-unknown",
      "-p",
      "lonim-wasm",
      "--crate-type",
      "cdylib",
    ],
    { cwd: ROOT, stdio: "inherit" },
  );
  if (cargo.status !== 0) {
    throw new Error("cargo could not build crates/lonim-wasm (see the errors above)");
  }
  const core = readFileSync(join(ROOT, "target/wasm32-unknown-unknown/release/lonim_wasm.wasm"));
  const component = await componentNew(core);
  const { files } = await transpile(component, {
    name: "lonim",
    map: { "lonim:engine/host": "../host.ts" },
    quiet: true,
  });
  rmSync(OUT, { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(OUT, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
}

/** Builds the engine when a crate source is newer than the generated module. */
export async function ensureEngine(): Promise<void> {
  if (!existsSync(join(ROOT, "crates/lonim-wasm"))) return;
  if (Math.max(...CRATES.map((c) => newest(join(c, "src"))), newest(join(ROOT, "crates/lonim-wasm/wit"))) > built()) {
    await buildEngine();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildEngine();
}
