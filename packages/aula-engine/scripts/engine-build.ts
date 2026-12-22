// Builds the two WebAssembly components of a checkout: a Rust crate (wasm32-unknown-unknown)
// -> a component (`jco new`) -> the components it imports plugged in (crates/aula-compose, as
// `wac plug`) -> JS + core wasm in a `generated` folder (`jco transpile`).
// - the engine: crates/aula-engine -> packages/aula-engine/src/generated, as an `instantiate` function
//   that does nothing at import time: src/load.ts compiles its core wasm files and passes the
//   host (src/host.ts) in `engineClient()`. eSpeak NG (crates/aula-voice-g2p/espeak/espeak.wasm,
//   built by its own build.sh and committed) is plugged in;
// - the cloud component: crates/aula-cloud (the world `cloud` of engine.wit) ->
//   packages/aula-engine/src/cloud/generated, as an `instantiate` function too: the aula-cloud
//   Worker loads only it (src/cloud/).
// It also builds the sampler of the scene (crates/aula-sampler) as a plain core module, with no
// component: packages/aula-engine/src/generated/sampler.wasm. The render worker of the web app
// loads it (src/sampler.ts). The native `constants` binary of the engine
// (crates/aula-engine/src/bin/constants.rs) gives generated/constants.ts. The program of
// crates/aula-cloud-contract gives packages/aula-cloud-core/src/generated/contract.ts. Last, the license
// texts of the Rust crates in the three wasm files: generated/rust-crates-LICENSES.txt
// (rust-licenses.ts).
// `pnpm build:engine` and the package's `prepare` run it. A published package ships the built
// components.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempDisposableSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { COMPONENT_OUTPUTS } from "./components.ts";
import { RUST_LICENSES_FILE, WASM, writeRustLicenses } from "./rust-licenses.ts";
import { writeSccacheConfig } from "./sccache-config.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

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
    crate: "aula-cloud",
    out: join(ROOT, COMPONENT_OUTPUTS.cloud),
    name: "aula-cloud",
    lazy: true,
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

interface WasmReader {
  bytes: Uint8Array;
  at: number;
  end: number;
}

/** A LEB128 number of `reader` (unsigned). */
function readUleb(reader: WasmReader): number {
  let value = 0;
  let shift = 0;
  for (;;) {
    if (reader.at >= reader.end) throw new Error("wasm ends in a LEB128 number");
    const byte = reader.bytes[reader.at++] ?? 0;
    value += (byte & 0x7f) * 2 ** shift;
    shift += 7;
    if ((byte & 0x80) === 0) return value;
  }
}

/** A UTF-8 string of `reader` (its length first). */
function wasmString(reader: WasmReader): string {
  const length = readUleb(reader);
  const end = reader.at + length;
  if (end > reader.end) throw new Error("wasm string ends past its section");
  const text = new TextDecoder().decode(reader.bytes.subarray(reader.at, end));
  reader.at = end;
  return text;
}

/** The TypeScript type of a wasm value type. */
function wasmType(byte: number): string {
  switch (byte) {
    case 0x7f:
    case 0x7d:
    case 0x7c:
      return "number";
    case 0x7e:
      return "bigint";
    default:
      throw new Error(`sampler.wasm has an unknown value type 0x${byte.toString(16)}`);
  }
}

interface WasmFunctionType {
  params: string[];
  results: string[];
}

interface WasmExport {
  name: string;
  kind: number;
  index: number;
}

/** The TypeScript interface of the exports of the sampler core module `bytes`, from its type,
 * function and export sections. */
function samplerExportsSource(bytes: Uint8Array): string {
  let types: WasmFunctionType[] = [];
  const importedFunctions: number[] = [];
  let functionTypes: number[] = [];
  const exports: WasmExport[] = [];
  const whole: WasmReader = { bytes, at: 8, end: bytes.length };
  while (whole.at < whole.end) {
    const id = bytes[whole.at++] ?? 0;
    const size = readUleb(whole);
    const end = whole.at + size;
    if (end > whole.end) throw new Error("wasm section ends past the file");
    const section: WasmReader = { bytes, at: whole.at, end };
    if (id === 1) {
      types = [];
      const count = readUleb(section);
      for (let i = 0; i < count; i++) {
        const form = bytes[section.at++] ?? 0;
        if (form !== 0x60) throw new Error(`sampler.wasm has a type that is not a function (0x${form.toString(16)})`);
        const params = Array.from({ length: readUleb(section) }, () => wasmType(bytes[section.at++] ?? 0));
        const results = Array.from({ length: readUleb(section) }, () => wasmType(bytes[section.at++] ?? 0));
        types.push({ params, results });
      }
    } else if (id === 2) {
      const count = readUleb(section);
      for (let i = 0; i < count; i++) {
        wasmString(section);
        wasmString(section);
        const kind = bytes[section.at++] ?? 0;
        if (kind !== 0) throw new Error(`sampler.wasm imports a non-function kind ${String(kind)}`);
        importedFunctions.push(readUleb(section));
      }
    } else if (id === 3) {
      functionTypes = Array.from({ length: readUleb(section) }, () => readUleb(section));
    } else if (id === 7) {
      const count = readUleb(section);
      for (let i = 0; i < count; i++) {
        exports.push({ name: wasmString(section), kind: bytes[section.at++] ?? 0, index: readUleb(section) });
      }
    }
    whole.at = end;
  }
  const typeOf = (index: number): WasmFunctionType => {
    const typeIndex =
      index < importedFunctions.length ? importedFunctions[index] : functionTypes[index - importedFunctions.length];
    const type = typeIndex == null ? undefined : types[typeIndex];
    if (type == null) throw new Error(`sampler.wasm has no type for function ${String(index)}`);
    return type;
  };
  const lines = exports.map((one) => {
    if (one.kind === 2) return `  ${one.name}: { buffer: ArrayBuffer };`;
    if (one.kind !== 0) throw new Error(`sampler.wasm exports ${one.name} with kind ${String(one.kind)}`);
    const type = typeOf(one.index);
    const params = type.params.map((param, i) => `arg${String(i)}: ${param}`).join(", ");
    const result = type.results.length === 0 ? "void" : type.results.join(", ");
    return `  ${one.name}(${params}): ${result};`;
  });
  return [
    "// Written by scripts/engine-build.ts from the type, function and export sections of sampler.wasm.",
    "// Do not edit: `pnpm build:engine` replaces it.",
    "",
    "/** The exports of crates/aula-sampler. */",
    "export interface SamplerExports {",
    ...lines,
    "}",
    "",
  ].join("\n");
}

/** The JSON that the `constants` binary of the engine prints, with the names of the generated file. */
interface GeneratedConstants {
  origin: [number, number];
  up: [number, number];
  down: [number, number];
  left: [number, number];
  right: [number, number];
  ul: [number, number];
  ur: [number, number];
  dl: [number, number];
  dr: [number, number];
  frameWidth: number;
  frameHeight: number;
  noticeBand: number;
  pixelWidth: number;
  white: string;
  black: string;
  fps: number;
  ops: { clear: number; fill: number; stroke: number; picture: number };
  opWords: { clear: number; fill: number; stroke: number; picture: number };
  slots: {
    outline: number;
    position: number;
    scale: number;
    fillColor: number;
    rotation: number;
    fillOpacity: number;
    opacity: number;
    strokeColor: number;
    strokeOpacity: number;
    strokeWidth: number;
    morph: number;
  };
  kinds: {
    hold: number;
    transform: number;
    morph: number;
    raw: number;
    partial: number;
    borderFill: number;
    along: number;
  };
  layers: { chrome: number; picture: number; fill: number; stroke: number; notice: number };
  videoPageMark: string;
}

function numberText(value: number): string {
  if (!Number.isFinite(value)) throw new Error(`the engine constant ${String(value)} is not a finite number`);
  return String(value);
}

function pointText(point: readonly [number, number]): string {
  return `[${numberText(point[0] ?? 0)}, ${numberText(point[1] ?? 0)}]`;
}

function objectText(name: string, entries: readonly (readonly [string, number])[]): string {
  const fields = entries.map(([key, value]) => `${key}: ${numberText(value)}`).join(", ");
  return `export const ${name} = { ${fields} } as const;`;
}

/** The TypeScript values of the engine's constants, with no import of the engine. */
function constantsSource(c: GeneratedConstants): string {
  return [
    "// Written by scripts/engine-build.ts from `constants` of the engine (crates/aula-engine/src/mobject.rs).",
    "// Do not edit: `pnpm build:engine` replaces it. It has no import of the engine.",
    "",
    `export const ORIGIN: [number, number] = ${pointText(c.origin)};`,
    `export const UP: [number, number] = ${pointText(c.up)};`,
    `export const DOWN: [number, number] = ${pointText(c.down)};`,
    `export const LEFT: [number, number] = ${pointText(c.left)};`,
    `export const RIGHT: [number, number] = ${pointText(c.right)};`,
    `export const UL: [number, number] = ${pointText(c.ul)};`,
    `export const UR: [number, number] = ${pointText(c.ur)};`,
    `export const DL: [number, number] = ${pointText(c.dl)};`,
    `export const DR: [number, number] = ${pointText(c.dr)};`,
    `export const FRAME_HEIGHT = ${numberText(c.frameHeight)};`,
    `export const FRAME_WIDTH = ${numberText(c.frameWidth)};`,
    `export const NOTICE_BAND = ${numberText(c.noticeBand)};`,
    `export const PIXEL_WIDTH = ${numberText(c.pixelWidth)};`,
    `export const WHITE = ${JSON.stringify(c.white)};`,
    `export const BLACK = ${JSON.stringify(c.black)};`,
    `export const FPS = ${numberText(c.fps)};`,
    objectText("OP", [
      ["CLEAR", c.ops.clear],
      ["FILL", c.ops.fill],
      ["STROKE", c.ops.stroke],
      ["PICTURE", c.ops.picture],
    ]),
    objectText("OP_WORDS", [
      ["CLEAR", c.opWords.clear],
      ["FILL", c.opWords.fill],
      ["STROKE", c.opWords.stroke],
      ["PICTURE", c.opWords.picture],
    ]),
    objectText("SLOT", [
      ["OUTLINE", c.slots.outline],
      ["POSITION", c.slots.position],
      ["SCALE", c.slots.scale],
      ["FILL_COLOR", c.slots.fillColor],
      ["ROTATION", c.slots.rotation],
      ["FILL_OPACITY", c.slots.fillOpacity],
      ["OPACITY", c.slots.opacity],
      ["STROKE_COLOR", c.slots.strokeColor],
      ["STROKE_OPACITY", c.slots.strokeOpacity],
      ["STROKE_WIDTH", c.slots.strokeWidth],
      ["MORPH", c.slots.morph],
    ]),
    objectText("KIND", [
      ["HOLD", c.kinds.hold],
      ["TRANSFORM", c.kinds.transform],
      ["MORPH", c.kinds.morph],
      ["RAW", c.kinds.raw],
      ["PARTIAL", c.kinds.partial],
      ["BORDER_FILL", c.kinds.borderFill],
      ["ALONG", c.kinds.along],
    ]),
    objectText("LAYER", [
      ["CHROME", c.layers.chrome],
      ["PICTURE", c.layers.picture],
      ["FILL", c.layers.fill],
      ["STROKE", c.layers.stroke],
      ["NOTICE", c.layers.notice],
    ]),
    `export const VIDEO_PAGE_MARK = ${JSON.stringify(c.videoPageMark)};`,
    "",
  ].join("\n");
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
  // jco is a development dependency: only a checkout builds the components. The cache key of the
  // components has the locked versions of these packages (COMPONENT_PACKAGES of components.ts).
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
      "--lib",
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
    } else if (name.endsWith(".d.ts")) {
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
 * that folder), and its TypeScript exports from the module. */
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
  const dir = join(ROOT, COMPONENT_OUTPUTS.engine);
  const bytes = stripNames(readFileSync(wasm));
  writeFileSync(join(dir, "sampler.wasm"), bytes);
  writeFileSync(join(dir, "sampler-exports.ts"), samplerExportsSource(bytes));
}

/** What the native program `bin` of the crate `crate` prints. */
function printed(crate: string, bin: string): string {
  const args = ["run", "--release", "--locked", "--quiet", "-p", crate, "--bin", bin];
  const run = spawnSync("cargo", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (run.status !== 0) throw new Error(`cargo could not run ${bin} of crates/${crate} (see the errors above)`);
  return run.stdout;
}

/** Writes the JSON of the native `constants` binary of crates/aula-engine as the TypeScript values
 * into the engine's generated folder. */
function writeConstants(): void {
  const constants: GeneratedConstants = JSON.parse(printed("aula-engine", "constants"));
  writeFileSync(join(ROOT, COMPONENT_OUTPUTS.engine, "constants.ts"), constantsSource(constants));
}

/** Writes the types of the pages and the actions of aula-cloud (crates/aula-cloud-contract). */
function writeCloudContract(): void {
  const dir = join(ROOT, COMPONENT_OUTPUTS.contract);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "contract.ts"), printed("aula-cloud-contract", "aula-cloud-contract"));
}

writeSccacheConfig(ROOT, process.env);
for (const component of COMPONENTS) await build(component);
writeConstants();
writeCloudContract();
buildSampler();
// The licenses of the Rust crates in the three wasm files (rust-licenses.ts).
writeRustLicenses(ROOT, join(ROOT, COMPONENT_OUTPUTS.engine, RUST_LICENSES_FILE), WASM);
