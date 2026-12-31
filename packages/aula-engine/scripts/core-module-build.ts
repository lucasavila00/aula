// The build of a plain core module: a Rust crate that becomes one small WebAssembly file with no
// component, and the TypeScript interface of its exports. engine-build.ts builds the
// sampler with `buildCoreModule`. Another package runs the command
// `pnpm --filter aula-engine core-module <crate> <file> <type> <target> <folder>`: @beff/aula-voice builds its voices with it.
// <target> is that of cargo: wasm32-unknown-unknown, or wasm32-wasip1-threads for a module with threads, which imports its memory
// and some functions of WASI. <folder> is an absolute path. src/core-module.ts has what the code that runs such a module needs.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The flags of the shipped wasm: no path of the build machine in it (the panic locations). The crates of the
 * registry, of the checkout and of the standard library (its sources, when the toolchain has the
 * rust-src component) are under short names. Cargo adds these flags of `--config` to those of
 * .cargo/config.toml. */
function wasmFlags(target: string): string {
  const cargoHome = process.env["CARGO_HOME"] ?? join(homedir(), ".cargo");
  const sysroot = spawnSync("rustc", ["--print", "sysroot"], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
  const remap = [
    `--remap-path-prefix=${cargoHome}=/cargo`,
    `--remap-path-prefix=${ROOT.replace(/\/$/, "")}=/aula`,
    `--remap-path-prefix=${join(sysroot, "lib/rustlib/src/rust")}=/rust`,
  ];
  return `target.${target}.rustflags=${JSON.stringify(remap)}`;
}

/** The core wasm module `bytes` with no `name` custom section: the names show only in a JS stack
 * of a wasm trap, and they are about a tenth of the file. */
export function stripNames(bytes: Uint8Array): Uint8Array {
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
    case 0x7b:
      // A SIMD value, which JavaScript does not have: only the functions inside the module take it.
      return "never";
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

/** A core module: its crate, the name of its file, the name of the TypeScript interface of its exports, and its target. */
interface CoreModule {
  crate: string;
  file: string;
  type: string;
  target: string;
}

/** The TypeScript interface of the exports of the core module `bytes`, from its type,
 * function and export sections. */
function exportsSource({ crate, file, type: interfaceName }: Omit<CoreModule, "target">, bytes: Uint8Array): string {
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
        if (kind === 0) importedFunctions.push(readUleb(section));
        else if (kind === 2) {
          // A memory: its flags, its first size, and its largest size when bit 0 of the flags is set.
          const hasMost = (readUleb(section) & 1) !== 0;
          readUleb(section);
          if (hasMost) readUleb(section);
        } else throw new Error(`the module imports a value of the kind ${String(kind)}`);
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
    `// Written by scripts/core-module-build.ts of aula-engine from the type, function and export sections of ${file}.wasm.`,
    "// Do not edit: `pnpm build:engine` replaces it.",
    "",
    `/** The exports of crates/${crate}. */`,
    `export interface ${interfaceName} {`,
    ...lines,
    "}",
    "",
  ].join("\n");
}

/** Runs cargo in the checkout for the target `target` of WebAssembly, or fails with `what`. */
export function cargo(target: string, args: string[], what: string): void {
  const run = spawnSync("cargo", ["--config", wasmFlags(target), ...args], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (run.status !== 0) throw new Error(`cargo could not ${what} (see the errors above)`);
}

/** Builds the core module `module` into the folder `folder`: `<file>.wasm`, and its TypeScript exports,
 * `<file>-exports.ts`. */
export function buildCoreModule(module: CoreModule, folder: string): void {
  const args = ["build", "--release", "--locked", "--quiet", "--target", module.target, "-p", module.crate];
  cargo(module.target, args, `build crates/${module.crate}`);
  const wasm = join(ROOT, "target", module.target, "release", `${module.crate.replaceAll("-", "_")}.wasm`);
  const bytes = stripNames(readFileSync(wasm));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${module.file}.wasm`), bytes);
  writeFileSync(join(folder, `${module.file}-exports.ts`), exportsSource(module, bytes));
}

if (import.meta.main) {
  const [crate, file, type, target, folder] = process.argv.slice(2);
  if (crate == null || file == null || type == null || target == null || folder == null) {
    throw new Error("usage: core-module-build.ts <crate> <file> <type> <target> <folder>");
  }
  buildCoreModule({ crate, file, type, target }, folder);
}
