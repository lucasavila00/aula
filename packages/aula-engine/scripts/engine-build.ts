// Builds the two WebAssembly components of a checkout: a Rust crate (wasm32-unknown-unknown)
// -> a component (`jco new`) -> the components it imports plugged in (crates/aula-compose, as
// `wac plug`) -> JS + core wasm in a `generated` folder (`jco transpile`).
// - the engine: crates/aula-engine -> packages/aula-engine/src/generated, as an `instantiate` function
//   that does nothing at import time: src/load.ts compiles its core wasm files and passes the
//   host (src/host.ts) in `engineClient()`. eSpeak NG (crates/aula-voice-g2p/espeak/espeak.wasm,
//   built by its own build.sh and committed) is plugged in;
// - the renderer: crates/aula-render -> packages/aula-cli/src/generated.
// It also builds the sampler of the scene (crates/aula-sampler) as a plain core module, with no
// component: packages/aula-engine/src/generated/sampler.wasm. The render worker of the web app
// loads it (src/sampler.ts). Last, the license texts of the Rust crates in the three wasm files:
// generated/rust-crates-LICENSES.txt (rust-licenses.ts).
// `pnpm build:engine` and the package's `prepare` run it. A published package ships the built
// components.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempDisposableSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { cargoEnv } from "./cargo-env.ts";
import { COMPONENT_OUTPUTS } from "./components.ts";
import { RUST_LICENSES_FILE, writeRustLicenses } from "./rust-licenses.ts";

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

// No path of the build machine in the shipped wasm (the panic locations): the crates of the
// registry, of the checkout and of the standard library (its sources, when the toolchain has the
// rust-src component) under short names. Cargo adds these flags of `--config` to those of
// .cargo/config.toml.
const CARGO_HOME = process.env["CARGO_HOME"] ?? join(homedir(), ".cargo");
const SYSROOT = spawnSync("rustc", ["--print", "sysroot"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
const REMAP = [
  `--remap-path-prefix=${CARGO_HOME}=/cargo`,
  `--remap-path-prefix=${ROOT.replace(/\/$/, "")}=/aula`,
  `--remap-path-prefix=${join(SYSROOT, "lib/rustlib/src/rust")}=/rust`,
];
const WASM_FLAGS = `target.wasm32-unknown-unknown.rustflags=${JSON.stringify(REMAP)}`;

/** The core wasm module `bytes` with no `name` custom section: the names show only in a JS stack
 * of a wasm trap, and they are about a tenth of the file. */
function stripNames(bytes: Uint8Array): Uint8Array {
  const leb = (at: number): [number, number] => {
    let value = 0;
    let shift = 0;
    for (;;) {
      const byte = bytes[at++];
      if (byte == null) throw new Error("wasm ends in a LEB128 number");
      value += (byte & 0x7f) * 2 ** shift;
      shift += 7;
      if ((byte & 0x80) === 0) return [value, at];
    }
  };
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let at = 8;
  while (at < bytes.length) {
    const [size, body] = leb(at + 1);
    const end = body + size;
    let named = false;
    if (bytes[at] === 0) {
      const [length, name] = leb(body);
      named = Buffer.from(bytes.subarray(name, name + length)).toString("utf8") === "name";
    }
    if (!named) kept.push(bytes.subarray(at, end));
    at = end;
  }
  return Buffer.concat(kept);
}

/** jco writes a WIT `option<T>` as `T | undefined` (or `field?: T` in a record), and reads both
 * `null` and `undefined` as none. Widen each option to `T | null | undefined` so a wrapper passes
 * an option through with no conversion. */
function widenOptions(text: string): string {
  return text
    .replaceAll(" | undefined", " | null | undefined")
    .replace(/^(\s*(?:"[^"]+"|[A-Za-z_$][\w$-]*)\?: )(.+),$/gm, "$1$2 | null | undefined,");
}

/** Runs cargo in the checkout, or fails with `what`. */
function cargo(args: string[], what: string): void {
  const run = spawnSync("cargo", ["--config", WASM_FLAGS, ...args], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, ...CARGO_ENV },
  });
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
  const { componentNew } = await import("@bytecodealliance/jco");
  const { transpileBytes } = await import("@bytecodealliance/jco-transpile");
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
  const { files } = await transpileBytes(built, {
    name: component.name,
    ...(component.lazy === true ? { instantiation: "async" as const } : {}),
    // The runtime with no diagnostics: the glue of the debug profile calls `debugLog` (it reads
    // `process.env.JCO_DEBUG`) on each call into the engine.
    runtimeProfile: "checked",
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
    } else if (name.startsWith("interfaces/") && name.endsWith(".d.ts")) {
      writeFileSync(path, widenOptions(Buffer.from(bytes).toString("utf8")));
    } else {
      writeFileSync(path, name.endsWith(".wasm") ? stripNames(bytes) : bytes);
    }
  }
  if (component.crate === "aula-engine") {
    for (const name of [
      "gb_gold.bin",
      "gb_silver.bin",
      "spacy_en.bin",
      "spacy_pt.bin",
      "spacy_es.bin",
      "tagger.bin",
      "symbols.bin",
    ]) {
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
  writeFileSync(join(ROOT, COMPONENT_OUTPUTS.engine, "sampler.wasm"), stripNames(readFileSync(wasm)));
}

for (const component of COMPONENTS) await build(component);
buildSampler();
// The licenses of the Rust crates in the three wasm files (rust-licenses.ts).
writeRustLicenses(ROOT, join(ROOT, COMPONENT_OUTPUTS.engine, RUST_LICENSES_FILE));
