// Builds the two WebAssembly components of a checkout: a Rust crate (wasm32-unknown-unknown)
// -> a component (`jco new`) -> JS + core wasm in a `generated` folder (`jco transpile`).
// - the engine: crates/lonim-wasm -> packages/lonim/src/generated, with the host imports
//   mapped to src/host.ts;
// - the renderer: crates/lonim-render -> packages/lonim-cli/src/generated.
// `pnpm build:engine` and the package's `prepare` run it; the CLI calls ensureEngine() first,
// which rebuilds a component when one of its crate sources is newer than its generated module.
// An installed package has no crates: it ships the built components, and ensureEngine() does
// nothing.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

interface Component {
  /** The crate that is the component. */
  crate: string;
  /** The sources compiled into it: crate `src` folders and its WIT folder. */
  sources: string[];
  /** The folder of the jco output, and the module name. */
  out: string;
  name: string;
  map?: Record<string, string>;
}

const crates = (...names: string[]): string[] => names.map((c) => join(ROOT, "crates", `lonim-${c}`, "src"));

const COMPONENTS: Component[] = [
  {
    crate: "lonim-wasm",
    sources: [
      ...crates("core", "diagnostic", "engine", "lottie", "project", "wasm"),
      join(ROOT, "crates/lonim-wasm/wit"),
    ],
    out: join(ROOT, "packages/lonim/src/generated"),
    name: "lonim",
    map: { "lonim:engine/host": "../host.ts" },
  },
  {
    crate: "lonim-render",
    sources: [...crates("core", "render"), join(ROOT, "crates/lonim-render/wit")],
    out: join(ROOT, "packages/lonim-cli/src/generated"),
    name: "lonim-render",
  },
];

function newest(path: string): number {
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(stat.mtimeMs, ...readdirSync(path).map((name) => newest(join(path, name))));
}

function built(component: Component): number {
  try {
    return statSync(join(component.out, `${component.name}.js`)).mtimeMs;
    // oxlint-disable-next-line lonim/no-catch -- a component that is not built has no build time
  } catch {
    return 0;
  }
}

/** Builds one component and its JS bindings. */
async function build(component: Component): Promise<void> {
  // jco is a development dependency: only a checkout builds the components.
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
      component.crate,
      "--crate-type",
      "cdylib",
    ],
    { cwd: ROOT, stdio: "inherit" },
  );
  if (cargo.status !== 0) {
    throw new Error(`cargo could not build crates/${component.crate} (see the errors above)`);
  }
  const wasm = join(ROOT, "target/wasm32-unknown-unknown/release", `${component.crate.replace("-", "_")}.wasm`);
  const { files } = await transpile(await componentNew(readFileSync(wasm)), {
    name: component.name,
    ...(component.map === undefined ? {} : { map: component.map }),
    quiet: true,
  });
  rmSync(component.out, { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(component.out, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
}

/** Builds both components. */
export async function buildEngine(): Promise<void> {
  for (const component of COMPONENTS) await build(component);
}

/** Builds each component that one of its sources is newer than. */
export async function ensureEngine(): Promise<void> {
  if (!existsSync(join(ROOT, "crates"))) return;
  for (const component of COMPONENTS) {
    if (Math.max(...component.sources.map(newest)) > built(component)) await build(component);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildEngine();
}
