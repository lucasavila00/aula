// Builds the engine, the WebAssembly component of a checkout: a Rust crate (wasm32-unknown-unknown)
// -> a component (`jco new`) -> JS + core wasm in a `generated` folder (`jco transpile`).
// - the engine: crates/aula-engine -> packages/aula-engine/src/generated, as an `instantiate` function
//   that does nothing at import time: src/load.ts compiles its core wasm files and passes the
//   host (src/host.ts) in `engineClient()`.
//   generated/number-arguments.ts has the numbers that each function takes (number-arguments.ts).
// It also builds a plain core module (core-module-build.ts), with no component: generated/sampler.wasm, the sampler of the
// scene (crates/aula-sampler), which the paint worker of the web app loads (src/sampler.ts). The native `constants` binary of the engine
// (crates/aula-engine/src/bin/constants.rs) gives generated/constants.ts. The programs
// of three crates give their Rust types as TypeScript: crates/aula-site gives generated/site.ts,
// crates/aula-narration gives generated/narration.ts,
// and crates/aula-check gives generated/check.ts. Beff then makes the
// validators of the types of this package (src/parsers.ts): generated/parsers. Last, the license
// texts of the Rust crates in the wasm files, generated/rust-crates-LICENSES.txt
// (rust-licenses.ts), and the files of the crates that another package reads (built-files.ts).
// `pnpm build:engine` and the package's `prepare` run it. A published package ships the built
// components.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CRATE_NOTICES, ENGINE_WIT, GENERATED, HOSTED_LIST, RUST_LICENSES } from "./built-files.ts";
import { buildCoreModule, cargo, stripNames } from "./core-module-build.ts";
import { numberArgumentsSource } from "./number-arguments.ts";
import { WASM, writeRustLicenses } from "./rust-licenses.ts";
import { writeSccacheConfig } from "./sccache-config.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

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
    "// Written by scripts/engine-build.ts from the program `constants` (crates/aula-engine/src/bin/constants.rs).",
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
  // component has the locked versions of these packages (COMPONENT_PACKAGES of dev-scripts).
  const { componentNew } = await import("@bytecodealliance/jco");
  const { transpileBytes } = await import("@bytecodealliance/jco-transpile");
  cargo(
    "wasm32-unknown-unknown",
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
  rmSync(GENERATED, { recursive: true, force: true });
  const interfaces = new Map<string, string>();
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(GENERATED, name);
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
  writeFileSync(join(GENERATED, "component-types.ts"), componentTypesSource(interfaces));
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
  writeFileSync(join(GENERATED, "constants.ts"), constantsSource(constants));
}

/** Writes the Rust types that TypeScript also uses, and the validators of those of this package. */
function writeTypes(): void {
  writeFileSync(join(GENERATED, "site.ts"), printed("aula-site", "typescript"));
  writeFileSync(join(GENERATED, "narration.ts"), printed("aula-narration", "narration-types"));
  writeFileSync(join(GENERATED, "check.ts"), printed("aula-check", "check-types"));
  const beff = spawnSync(join(ROOT, "node_modules/.bin/beff"), ["-p", "beff.json"], {
    cwd: join(ROOT, "packages/aula-engine"),
    stdio: "inherit",
  });
  if (beff.status !== 0) throw new Error("beff could not make the validators of aula-engine (see the errors above)");
}

/** Copies the files of the crates that another package reads. */
function copyCrateFiles(): void {
  const args = ["metadata", "--format-version", "1", "--locked", "--no-deps"];
  const { packages }: { packages: { name: string; manifest_path: string }[] } = JSON.parse(
    execFileSync("cargo", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 }),
  );
  const folders = new Map(packages.map((crate) => [crate.name, dirname(crate.manifest_path)]));
  const copy = (crate: string, file: string, to: string): void => {
    const folder = folders.get(crate);
    if (folder == null) throw new Error(`the workspace has no crate ${crate}`);
    copyFileSync(join(folder, file), to);
  };
  mkdirSync(join(GENERATED, "notices"), { recursive: true });
  for (const [name, crate, file] of CRATE_NOTICES) copy(crate, file, join(GENERATED, "notices", name));
  copy("aula-cdn", "hosted.tsv", HOSTED_LIST);
  copy("aula-engine", "wit/engine.wit", ENGINE_WIT);
}

writeSccacheConfig(ROOT, process.env);
await buildEngine();
writeConstants();
writeTypes();
// After the engine, which clears the folder.
const sampler = { crate: "aula-sampler", file: "sampler", type: "SamplerExports", target: "wasm32-unknown-unknown" };
buildCoreModule(sampler, GENERATED);
// The licenses of the Rust crates in the wasm files, that of @beff/aula-voice too (rust-licenses.ts).
writeRustLicenses(RUST_LICENSES, WASM);
copyCrateFiles();
writeFileSync(join(GENERATED, "number-arguments.ts"), numberArgumentsSource(readFileSync(ENGINE_WIT, "utf8")));
