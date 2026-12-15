// Builds the two WebAssembly components of a checkout: a Rust crate (wasm32-unknown-unknown)
// -> a component (`jco new`) -> the components it imports plugged in (crates/aula-compose, as
// `wac plug`) -> JS + core wasm in a `generated` folder (`jco transpile`).
// - the engine: crates/aula-engine -> packages/aula-engine/src/generated, as an `instantiate` function
//   that does nothing at import time: src/load.ts compiles its core wasm files and passes the
//   host (src/host.ts) on the first `loadEngine()`. eSpeak NG (crates/aula-voice-g2p/espeak/espeak.wasm,
//   built by its own build.sh and committed) is plugged in;
// - the renderer: crates/aula-render -> packages/aula-cli/src/generated.
// It also builds the sampler of the scene (crates/aula-sampler) as a plain core module, with no
// component: packages/aula-engine/src/generated/sampler.wasm. The render worker of the web app
// loads it (src/sampler.ts).
// `pnpm build:engine` and the package's `prepare` run it. A published package ships the built
// components.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempDisposableSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cargoEnv } from "./cargo-env.ts";
import { COMPONENT_OUTPUTS } from "./components.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CARGO_ENV = cargoEnv(ROOT, process.env);

interface Component {
  /** The crate that is the component. */
  crate: string;
  /** The folder of the jco output, and the module name. */
  out: string;
  name: string;
  /** True for a component that loads only when it is called, with no top-level await. */
  lazy?: boolean | null | undefined;
  /** Components that satisfy some of its imports. */
  plugs?: string[] | null | undefined;
}

const COMPONENTS: Component[] = [
  {
    crate: "aula-engine",
    out: join(ROOT, COMPONENT_OUTPUTS.engine),
    name: "aula",
    lazy: true,
    plugs: [join(ROOT, "crates/aula-voice-g2p/espeak/espeak.wasm")],
  },
  {
    crate: "aula-render",
    out: join(ROOT, COMPONENT_OUTPUTS.renderer),
    name: "aula-render",
  },
];

/** Runs cargo in the checkout, or fails with `what`. */
function cargo(args: string[], what: string): void {
  const run = spawnSync("cargo", args, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...CARGO_ENV } });
  if (run.status !== 0) throw new Error(`cargo could not ${what} (see the errors above)`);
}

/** `socket` with `plug` plugged into the imports that it exports (crates/aula-compose). */
function plugInto(socket: Uint8Array, plug: string): Uint8Array {
  using dirFolder = mkdtempDisposableSync(join(tmpdir(), "aula-compose-"));
  const dir = dirFolder.path;
  writeFileSync(join(dir, "socket.wasm"), socket);
  const args = [join(dir, "socket.wasm"), plug, join(dir, "out.wasm")];
  cargo(["run", "--release", "--locked", "--quiet", "-p", "aula-compose", "--", ...args], `plug ${plug} in`);
  return readFileSync(join(dir, "out.wasm"));
}

/** Builds one component and its JS bindings. */
async function build(component: Component): Promise<void> {
  // jco is a development dependency: only a checkout builds the components.
  const { componentNew, transpile } = await import("@bytecodealliance/jco");
  // The G2P's data files (#600): `build.rs` copies them where the env says, and the copies
  // reach `generated/` with the components (below).
  const dataDir = join(ROOT, "target", "aula-voice-g2p-data");
  if (component.crate === "aula-engine") process.env.AULA_G2P_DATA_OUT = dataDir;
  cargo(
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
    `build crates/${component.crate}`,
  );
  const wasm = join(ROOT, "target/wasm32-unknown-unknown/release", `${component.crate.replace("-", "_")}.wasm`);
  let built = await componentNew(readFileSync(wasm));
  for (const plug of component.plugs ?? []) built = plugInto(built, plug);
  const { files } = await transpile(built, {
    name: component.name,
    ...(component.lazy === true ? { instantiation: "async" as const } : {}),
    // The runtime with no diagnostics: the glue of the debug profile calls `debugLog` (it reads
    // `process.env.JCO_DEBUG`) on each call into the engine.
    runtimeProfile: "checked",
    quiet: true,
  });
  rmSync(component.out, { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(component.out, name);
    mkdirSync(dirname(path), { recursive: true });
    // jco writes a top-level `"use components";` for browser telemetry. It has no
    // effect at run time. Bundlers warn that they may drop it, so remove it here.
    if (name.endsWith(".js")) {
      const text = Buffer.from(bytes)
        .toString("utf8")
        .replace(/^"use components";\r?\n/, "");
      writeFileSync(path, text);
    } else {
      writeFileSync(path, bytes);
    }
  }
  if (component.crate === "aula-engine") {
    for (const name of ["gb_gold.bin", "gb_silver.bin", "spacy_en.bin", "tagger.bin", "symbols.bin"]) {
      copyFileSync(join(dataDir, name), join(component.out, name));
    }
  }
}

/** Builds the sampler's core module into the engine's folder (after the engine, which clears
 * that folder). */
function buildSampler(): void {
  const args = [
    "build",
    "--release",
    "--locked",
    "--quiet",
    "--target",
    "wasm32-unknown-unknown",
    "-p",
    "aula-sampler",
  ];
  cargo(args, "build crates/aula-sampler");
  const wasm = join(ROOT, "target/wasm32-unknown-unknown/release/aula_sampler.wasm");
  copyFileSync(wasm, join(ROOT, COMPONENT_OUTPUTS.engine, "sampler.wasm"));
}

for (const component of COMPONENTS) await build(component);
buildSampler();
