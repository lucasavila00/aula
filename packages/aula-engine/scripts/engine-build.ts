// Builds the engine, the WebAssembly component of a checkout: a Rust crate (wasm32-unknown-unknown)
// -> a component (`jco new`) -> JS + core wasm in a `generated` folder (`jco transpile`).
// - the engine: crates/aula-engine -> packages/aula-engine/src/generated, as an `instantiate` function
//   that does nothing at import time: src/load.ts compiles its core wasm files and passes the
//   host (src/host.ts) in `engineClient()`.
// It also builds the plain core modules (CORE_MODULES), with no component: generated/sampler.wasm, the sampler of the
// scene (crates/aula-sampler), which the paint worker of the web app loads (src/sampler.ts), and
// generated/browser-voice.wasm, the voice (crates/aula-browser-voice), which the voice worker loads (src/browser-voice.ts). The native `constants` binary of the engine
// (crates/aula-engine/src/bin/constants.rs) gives generated/constants.ts. The programs
// of seven crates give their Rust types as TypeScript: crates/aula-contract gives generated/contract.ts,
// crates/aula-site gives generated/site.ts, crates/aula-sounds-page gives generated/sounds-page.ts, crates/aula-project-rules gives generated/project.ts, crates/aula-narration gives generated/narration.ts, crates/aula-check gives generated/check.ts, and crates/aula-cloud-contract gives generated/cloud-contract.txt, which aula-cloud-client copies (its scripts/contract.ts). Beff then makes the
// validators of the types of this package (src/parsers.ts): generated/parsers. Last, the license
// texts of the Rust crates in the wasm files, generated/rust-crates-LICENSES.txt
// (rust-licenses.ts), and the files of the crates that another package reads (built-files.ts).
// `pnpm build:engine` and the package's `prepare` run it. A published package ships the built
// components.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { copyCrateFiles } from "./built-files.ts";
import { COMPONENTS } from "./components.ts";
import { RUST_LICENSES_FILE, WASM, writeRustLicenses } from "./rust-licenses.ts";
import { writeSccacheConfig } from "./sccache-config.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The folder of the engine component. */
const ENGINE = join(ROOT, COMPONENTS);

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
      throw new Error(`a core module has an unknown value type 0x${byte.toString(16)}`);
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

/** A core module: its crate, the name of its file, and the name of the TypeScript interface of its exports. */
interface CoreModule {
  crate: string;
  file: string;
  type: string;
}

const CORE_MODULES: readonly CoreModule[] = [
  { crate: "aula-sampler", file: "sampler", type: "SamplerExports" },
  { crate: "aula-browser-voice", file: "browser-voice", type: "BrowserVoiceExports" },
];

/** The TypeScript interface of the exports of the core module `bytes`, from its type,
 * function and export sections. */
function exportsSource({ crate, file, type: interfaceName }: CoreModule, bytes: Uint8Array): string {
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
        if (form !== 0x60) throw new Error(`the module has a type that is not a function (0x${form.toString(16)})`);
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
        if (kind !== 0) throw new Error(`the module imports a non-function kind ${String(kind)}`);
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
    if (type == null) throw new Error(`the module has no type for function ${String(index)}`);
    return type;
  };
  const lines = exports.map((one) => {
    if (one.kind === 2) return `  ${one.name}: { buffer: ArrayBuffer };`;
    if (one.kind !== 0) throw new Error(`the module exports ${one.name} with kind ${String(one.kind)}`);
    const type = typeOf(one.index);
    const params = type.params.map((param, i) => `arg${String(i)}: ${param}`).join(", ");
    const result = type.results.length === 0 ? "void" : type.results.join(", ");
    return `  ${one.name}(${params}): ${result};`;
  });
  return [
    `// Written by scripts/engine-build.ts from the type, function and export sections of ${file}.wasm.`,
    "// Do not edit: `pnpm build:engine` replaces it.",
    "",
    `/** The exports of crates/${crate}. */`,
    `export interface ${interfaceName} {`,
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
  ops: Record<
    "clear" | "fill" | "stroke" | "picture" | "clip" | "unclip" | "area" | "focus" | "light" | "empty",
    number
  >;
  opWords: Record<
    "clear" | "fill" | "stroke" | "picture" | "clip" | "unclip" | "area" | "focus" | "light" | "empty",
    number
  >;
  kinds: {
    hold: number;
    transform: number;
    morph: number;
    keys: number;
    partial: number;
    borderFill: number;
    along: number;
  };
  layers: { fixedInFrame: number; picture: number; loop: number };
  /** The constants that the file has with these names and values. */
  named: Record<string, unknown>;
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

/** `value` in TypeScript. Only a list or a table is `as const`: the type of a default argument that is a
 * number stays `number`. */
const constantText = (value: unknown): string =>
  typeof value === "object" ? `${JSON.stringify(value)} as const` : JSON.stringify(value);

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
      ["AREA", c.ops.area],
      ["FOCUS", c.ops.focus],
      ["LIGHT", c.ops.light],
      ["CLIP", c.ops.clip],
      ["UNCLIP", c.ops.unclip],
      ["EMPTY", c.ops.empty],
    ]),
    objectText("OP_WORDS", [
      ["CLEAR", c.opWords.clear],
      ["FILL", c.opWords.fill],
      ["STROKE", c.opWords.stroke],
      ["PICTURE", c.opWords.picture],
      ["AREA", c.opWords.area],
      ["FOCUS", c.opWords.focus],
      ["LIGHT", c.opWords.light],
      ["CLIP", c.opWords.clip],
      ["UNCLIP", c.opWords.unclip],
      ["EMPTY", c.opWords.empty],
    ]),
    objectText("KIND", [
      ["HOLD", c.kinds.hold],
      ["TRANSFORM", c.kinds.transform],
      ["MORPH", c.kinds.morph],
      ["KEYS", c.kinds.keys],
      ["PARTIAL", c.kinds.partial],
      ["BORDER_FILL", c.kinds.borderFill],
      ["ALONG", c.kinds.along],
    ]),
    objectText("LAYER", [
      ["FIXED_IN_FRAME", c.layers.fixedInFrame],
      ["PICTURE", c.layers.picture],
      ["LOOP", c.layers.loop],
    ]),
    ...Object.entries(c.named).map(([name, value]) => `export const ${name} = ${constantText(value)};`),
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

/** Edits of the glue that jco writes: a text that it has one time, and the text in its place. */
const GLUE_EDITS = [
  // A set that nothing reads: it has the address of each handle that the engine ever made. JavaScript permits
  // 2^24 values in a set, and the engine stopped at the next handle.
  ["if (trackRep) table._createdReps.add(rep);", ""],
  // Each read of a result asks for the view of the memory. The getters `view.buffer` and `memory.buffer` are slow. When
  // the memory grows, its old buffer has no bytes, so an array of that buffer has the length 0.
  [
    "const $cm$dataView = (context, memory) => context.view.buffer === memory.buffer ? context.view : context.view = new DataView(memory.buffer);",
    `const $cm$dataView = (context, memory) => {
  if (context.memory === memory && context.bytes.length !== 0) return context.view;
  context.memory = memory;
  context.bytes = new Uint8Array(memory.buffer);
  return context.view = new DataView(memory.buffer);
};`,
  ],
  // The error in place of a `RangeError` keeps it: a full call stack is not a full memory.
  [
    'err = new RuntimeError("out of bounds memory access");',
    'err = new RuntimeError("out of bounds memory access", { cause: err });',
  ],
] as const;

/** The glue `text` with `GLUE_EDITS`. */
function editGlue(text: string): string {
  let edited = text;
  for (const [from, to] of GLUE_EDITS) {
    if (edited.split(from).length !== 2) throw new Error(`the glue of jco does not have one time: ${from}`);
    edited = edited.replace(from, () => to);
  }
  return edited;
}

/** Runs cargo in the checkout, or fails with `what`. */
function cargo(args: string[], what: string): void {
  const run = spawnSync("cargo", ["--config", WASM_FLAGS, ...args], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (run.status !== 0) throw new Error(`cargo could not ${what} (see the errors above)`);
}

/** `generated/component-types.ts`: the types that the interfaces of the component declare, with no function. The
 * functions have the names of functions of `@beff/aula` (`ink`, `polyline`). */
function componentTypesSource(interfaces: ReadonlyMap<string, string>): string {
  const lines = [...interfaces].flatMap(([file, text]) => {
    const names = [...text.matchAll(/^export (?:class|interface|type) (\w+)\b(?! = import\()/gm)].map(
      ([, name = ""]) => name,
    );
    return names.length === 0
      ? []
      : [`export type { ${names.join(", ")} } from "./${file.replace(/\.d\.ts$/, ".js")}";`];
  });
  return [
    "// Written by scripts/engine-build.ts from the declarations of the engine component.",
    "// Do not edit: `pnpm build:engine` replaces it.",
    "",
    ...lines,
    "",
  ].join("\n");
}

/** Builds the engine component and its JS bindings. */
async function buildEngine(): Promise<void> {
  // jco is a development dependency: only a checkout builds the component. The cache key of the
  // component has the locked versions of these packages (COMPONENT_PACKAGES of components.ts).
  const { componentNew } = await import("@bytecodealliance/jco");
  const { transpileBytes } = await import("@bytecodealliance/jco-transpile");
  cargo(
    [
      "rustc",
      "--release",
      "--locked",
      "--quiet",
      "--target",
      "wasm32-unknown-unknown",
      "-p",
      "aula-engine",
      "--lib",
      "--crate-type",
      "cdylib",
    ],
    "build crates/aula-engine",
  );
  const wasm = join(ROOT, "target/wasm32-unknown-unknown/release", "aula_engine.wasm");
  const built = await componentNew(readFileSync(wasm));
  const { files } = await transpileBytes(built, {
    name: "aula",
    // It loads only when it is called, with no top-level await.
    instantiation: "async",
    // The runtime with no diagnostics: the glue of the debug profile calls `debugLog` (it reads
    // `process.env.JCO_DEBUG`) on each call into the engine.
    runtimeProfile: "checked",
  });
  rmSync(ENGINE, { recursive: true, force: true });
  const interfaces = new Map<string, string>();
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(ENGINE, name);
    mkdirSync(dirname(path), { recursive: true });
    // jco writes a top-level `"use components";` for browser telemetry. It has no
    // effect at run time. Bundlers warn that they may drop it, so remove it here.
    if (name.endsWith(".js")) {
      const text = Buffer.from(bytes)
        .toString("utf8")
        .replace(/^"use components";\r?\n/, "");
      writeFileSync(path, name === "aula.js" ? editGlue(text) : text);
    } else if (name.endsWith(".d.ts")) {
      const text = widenOptions(Buffer.from(bytes).toString("utf8"));
      writeFileSync(path, text);
      if (name.startsWith("interfaces/")) interfaces.set(name, text);
    } else {
      writeFileSync(path, name.endsWith(".wasm") ? stripNames(bytes) : bytes);
    }
  }
  writeFileSync(join(ENGINE, "component-types.ts"), componentTypesSource(interfaces));
}

/** Builds each core module into the engine's folder (after the engine, which clears that folder), and its TypeScript
 * exports from the module. */
function buildCoreModules(): void {
  const crates = CORE_MODULES.flatMap(({ crate }) => ["-p", crate]);
  const args = ["build", "--release", "--locked", "--quiet", "--target", "wasm32-unknown-unknown", ...crates];
  cargo(args, "build the core modules");
  for (const module of CORE_MODULES) {
    const wasm = join(ROOT, "target/wasm32-unknown-unknown/release", `${module.crate.replaceAll("-", "_")}.wasm`);
    const bytes = stripNames(readFileSync(wasm));
    writeFileSync(join(ENGINE, `${module.file}.wasm`), bytes);
    writeFileSync(join(ENGINE, `${module.file}-exports.ts`), exportsSource(module, bytes));
  }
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
  writeFileSync(join(ENGINE, "constants.ts"), constantsSource(constants));
}

/** Writes the Rust types that TypeScript also uses, and the validators of those of this package. */
function writeTypes(): void {
  writeFileSync(join(ENGINE, "contract.ts"), printed("aula-contract", "aula-contract"));
  writeFileSync(join(ENGINE, "site.ts"), printed("aula-site", "typescript"));
  writeFileSync(join(ENGINE, "sounds-page.ts"), printed("aula-sounds-page", "sounds-page-types"));
  writeFileSync(join(ENGINE, "project.ts"), printed("aula-project-rules", "project-types"));
  writeFileSync(join(ENGINE, "narration.ts"), printed("aula-narration", "narration-types"));
  writeFileSync(join(ENGINE, "check.ts"), printed("aula-check", "check-types"));
  writeFileSync(join(ENGINE, "cloud-contract.txt"), printed("aula-cloud-contract", "aula-cloud-contract"));
  const beff = spawnSync(join(ROOT, "node_modules/.bin/beff"), ["-p", "beff.json"], {
    cwd: join(ROOT, "packages/aula-engine"),
    stdio: "inherit",
  });
  if (beff.status !== 0) throw new Error("beff could not make the validators of aula-engine (see the errors above)");
}

writeSccacheConfig(ROOT, process.env);
await buildEngine();
writeConstants();
writeTypes();
buildCoreModules();
// The licenses of the Rust crates in the two wasm files (rust-licenses.ts).
writeRustLicenses(ROOT, join(ENGINE, RUST_LICENSES_FILE), WASM);
copyCrateFiles(ROOT);
