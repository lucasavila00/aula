// The licenses of the Rust crates compiled into what aula ships (#1609): the wasm (`WASM`: aula.core.wasm of
// crates/aula-engine, sampler.wasm of crates/aula-sampler, and voice.wasm of crates/aula-browser-voice and text-voice.wasm of crates/aula-text-voice, in packages/aula-voice), and the aula program (crates/aula-cli). `cargo metadata` for its targets
// gives the resolved graph; the crates are those that the roots reach by normal dependencies, without the dev and build
// dependencies and without the proc macros (they run on the build machine). The workspace's own
// crates are aula's (MIT, LICENSE). Each crate's license files come from its source in the cargo
// registry. A few crates publish no license file: packages/aula-engine/licenses/<crate>-<version>/
// holds the files of their repository (i_overlay: github.com/iShape-Rust/iOverlay, i_key_sort:
// github.com/iShape-Rust/iKeySort; ts-rs: github.com/Aleph-Alpha/ts-rs; objc2-core-foundation and objc2-io-kit, which only macOS has:
// github.com/madsmtm/objc2; v8: github.com/denoland/rusty_v8, with the license of each part of
// V8 that its library has, at the commits of its submodules; the crates of github.com/oxc-project
// and github.com/Nugine/simd), for that one version, so a new version stops the build until
// someone checks its license again. Any other crate with no license file stops the build.
// - engine-build.ts writes the file of the wasm (`writeRustLicenses`) next to the engine component, so it
//   always matches the wasm; the player copies it.
// - `pnpm --filter aula-engine rust-licenses <crate> <target> <file>` writes the file of the aula program: the crates that
//   <crate> compiles for <target>. <file> is an absolute path. program-licenses.ts of aula-cli runs it for a release.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A binary that aula ships, or several: their crates, and the targets of cargo. */
interface Shipped {
  roots: readonly string[];
  targets: readonly string[];
  /** The first lines of the file. */
  intro: string;
}

export const WASM: Shipped = {
  roots: ["aula-engine", "aula-sampler", "aula-browser-voice", "aula-text-voice"],
  // The second one is that of the voice with threads.
  targets: ["wasm32-unknown-unknown", "wasm32-wasip1-threads"],
  intro:
    "The Rust crates compiled into the WebAssembly of aula's engine (aula.core.wasm, sampler.wasm)\n" +
    "and of its voices (voice.wasm, text-voice.wasm and text-voice-threads.wasm), each with its license and the license files of its source.\n\n",
};

interface Crate {
  name: string;
  version: string;
  license: string;
  dir: string;
  licenseFile: string | null | undefined;
}

interface Metadata {
  packages: Array<{
    id: string;
    name: string;
    version: string;
    license: string | null | undefined;
    license_file: string | null | undefined;
    manifest_path: string;
    source: string | null | undefined;
    targets: Array<{ kind: string[] }>;
  }>;
  resolve: {
    nodes: Array<{ id: string; deps: Array<{ pkg: string; dep_kinds: Array<{ kind: string | null | undefined }> }> }>;
  };
}

/** The JSON of `cargo metadata`: the fields read below. */
function isMetadata(value: unknown): value is Metadata {
  if (typeof value !== "object" || value == null) return false;
  const packages: unknown = Reflect.get(value, "packages");
  const resolve: unknown = Reflect.get(value, "resolve");
  if (!Array.isArray(packages) || typeof resolve !== "object" || resolve == null) return false;
  const nodes: unknown = Reflect.get(resolve, "nodes");
  return (
    Array.isArray(nodes) &&
    packages.every((p: unknown) => typeof p === "object" && p != null && typeof Reflect.get(p, "name") === "string")
  );
}

/** The third-party crates compiled into `shipped`, sorted by name and version. */
function shippedCrates({ roots, targets }: Shipped): Crate[] {
  const platforms = targets.flatMap((target) => ["--filter-platform", target]);
  const json = execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", ...platforms], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const metadata: unknown = JSON.parse(json);
  if (!isMetadata(metadata)) throw new Error("cargo metadata wrote no packages and resolve graph");
  const packages = new Map(metadata.packages.map((p) => [p.id, p]));
  const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
  const stack = metadata.packages.filter((p) => p.source == null && roots.includes(p.name)).map((p) => p.id);
  if (stack.length !== roots.length) throw new Error(`cargo metadata does not list all of ${roots.join(", ")}`);
  const seen = new Set<string>();
  for (let id = stack.pop(); id != null; id = stack.pop()) {
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) {
      if (!dep.dep_kinds.some((k) => k.kind == null)) continue;
      const pkg = packages.get(dep.pkg);
      if (pkg == null || pkg.targets.some((t) => t.kind.includes("proc-macro"))) continue;
      stack.push(dep.pkg);
    }
  }
  return [...seen]
    .flatMap((id) => {
      const p = packages.get(id);
      if (p == null || p.source == null) return [];
      if (p.license == null) throw new Error(`The crate ${p.name} ${p.version} has no license field`);
      const dir = dirname(p.manifest_path);
      return [{ name: p.name, version: p.version, license: p.license, dir, licenseFile: p.license_file }];
    })
    .toSorted((a, b) => (a.name === b.name ? cmp(a.version, b.version) : cmp(a.name, b.name)));
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The license files of the crates that publish none, from their repositories. */
const HELD = fileURLToPath(new URL("../licenses", import.meta.url));

/** The crates with the license files of another crate: one repository publishes them together, at one version. */
const FAMILIES: ReadonlyArray<readonly [crates: RegExp, head: string]> = [
  [/^oxc_.+$/, "oxc"],
  [/^vsimd$/, "base64-simd"],
];

/** The license files of the C libraries in the source of a crate, whose own license file is only that of the Rust code. */
const C_LIBRARIES: ReadonlyMap<string, string> = new Map([
  ["libmimalloc-sys", "c_src/mimalloc/v3/LICENSE"],
  ["onig_sys", "oniguruma/COPYING"],
]);

const LICENSE_NAME = /^(licen[cs]e|copying|copyright|unlicense|notice)/i;

/** The license files of a crate's source: the top-level files named like a license, the files of a
 * `LICENSES` folder, the file of the `license-file` field, and that of its C library. */
function licenseFiles(crate: Crate): string[] {
  const files = new Set<string>();
  for (const name of readdirSync(crate.dir)) {
    const path = join(crate.dir, name);
    const stat = statSync(path);
    if (stat.isFile() && LICENSE_NAME.test(name)) files.add(path);
    if (stat.isDirectory() && /^licen[cs]es$/i.test(name)) {
      for (const inner of readdirSync(path)) {
        if (statSync(join(path, inner)).isFile()) files.add(join(path, inner));
      }
    }
  }
  if (crate.licenseFile != null) files.add(join(crate.dir, crate.licenseFile));
  const library = C_LIBRARIES.get(crate.name);
  if (library != null) files.add(join(crate.dir, library));
  if (files.size === 0) {
    const held = join(HELD, `${crate.name}-${crate.version}`);
    for (const name of statSync(held, { throwIfNoEntry: false })?.isDirectory() === true ? readdirSync(held) : []) {
      files.add(join(held, name));
    }
  }
  return [...files].toSorted(cmp);
}

const RULE = "=".repeat(80);

/** The header line of a crate's entry. */
const header = (crate: { name: string; version: string }): string => `Crate: ${crate.name} ${crate.version}`;

/** Writes the license file of the crates compiled into `shipped` to `path`. */
export function writeRustLicenses(path: string, shipped: Shipped): void {
  const crates = shippedCrates(shipped);
  const missing: string[] = [];
  const entries = crates.map((crate) => {
    const top = `${RULE}\n${header(crate)}\nLicense: ${crate.license}\n${RULE}\n\n`;
    const files = licenseFiles(crate);
    if (files.length === 0) {
      const family = FAMILIES.find(([names]) => names.test(crate.name))?.[1];
      const head = crates.find((one) => one.name === family && one.version === crate.version);
      if (head != null) return `${top}Its license files are those of the crate ${head.name} ${head.version}.\n`;
      missing.push(`${crate.name} ${crate.version}`);
    }
    const texts = files.map(
      (file) =>
        `--- ${file.startsWith(HELD) ? relative(join(HELD, `${crate.name}-${crate.version}`), file) : relative(crate.dir, file)} ---\n\n${readFileSync(file, "utf8").trimEnd()}\n`,
    );
    return `${top}${texts.join("\n")}`;
  });
  if (missing.length > 0) {
    throw new Error(`These crates have no license file in their source: ${missing.join(", ")}`);
  }
  writeFileSync(path, shipped.intro + entries.join("\n"));
}

if (import.meta.main) {
  const [crate, target, file] = process.argv.slice(2);
  if (crate == null || target == null || file == null) {
    throw new Error("usage: rust-licenses.ts <crate> <target> <file>");
  }
  writeRustLicenses(file, {
    roots: [crate],
    targets: [target],
    intro:
      "The Rust crates compiled into the aula program, each with its license and the license files of its source.\n\n",
  });
}
