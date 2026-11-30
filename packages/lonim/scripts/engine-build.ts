// Builds the two WebAssembly components of a checkout: a Rust crate (wasm32-unknown-unknown)
// -> a component (`jco new`) -> JS + core wasm in a `generated` folder (`jco transpile`).
// - the engine: crates/lonim-wasm -> packages/lonim/src/generated, with the host imports
//   mapped to src/host.ts;
// - the renderer: crates/lonim-render -> packages/lonim-cli/src/generated.
// `pnpm build:engine` and the package's `prepare` run it. A published package ships the built
// components.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

interface Component {
  /** The crate that is the component. */
  crate: string;
  /** The folder of the jco output, and the module name. */
  out: string;
  name: string;
  map?: Record<string, string>;
}

const COMPONENTS: Component[] = [
  {
    crate: "lonim-wasm",
    out: join(ROOT, "packages/lonim/src/generated"),
    name: "lonim",
    map: { "lonim:engine/host": "../host.ts" },
  },
  {
    crate: "lonim-render",
    out: join(ROOT, "packages/lonim-cli/src/generated"),
    name: "lonim-render",
  },
];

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

for (const component of COMPONENTS) await build(component);
