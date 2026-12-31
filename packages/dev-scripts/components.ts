// The folders that `pnpm build:engine` writes with cargo, and the files and npm packages that their files come from. CI
// caches these folders under a key made from these inputs (`components-cache.ts`).
import { createHash } from "node:crypto";

/** The folders of the output, from the root of the checkout: of the engine build, of the voices, of the contract of aula with a page or a
 * host, and of the contract of the server of aula-cloud with its web app. */
export const COMPONENTS = [
  "packages/aula-engine/src/generated",
  "packages/aula-voice/src/generated",
  "packages/aula-contract/src/generated",
  "packages/aula-cloud-client/src/generated",
] as const;

/** The files that the components come from, as globs from the root of the checkout. */
export const COMPONENT_INPUTS = [
  "crates/**",
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  ".cargo/config.toml",
  "packages/aula-engine/scripts/engine-build.ts",
  "packages/aula-engine/scripts/core-module-build.ts",
  "packages/aula-engine/scripts/built-files.ts",
  "packages/aula-engine/scripts/rust-licenses.ts",
  "packages/aula-engine/licenses/**",
  "packages/aula-engine/beff.json",
  "packages/aula-engine/src/parsers.ts",
  "packages/aula-voice/scripts/build.ts",
  "packages/aula-contract/scripts/build.ts",
  "packages/aula-contract/beff.json",
  "packages/aula-contract/src/parsers.ts",
  "packages/aula-cloud-client/scripts/contract.ts",
  "packages/dev-scripts/components.ts",
] as const;

/** The npm packages that the builds use. The key has their locked
 * versions and those of all their dependencies, not the whole `pnpm-lock.yaml`: a change of
 * another package does not build the components again. */
export const COMPONENT_PACKAGES = ["@beff/cli", "@bytecodealliance/jco", "@bytecodealliance/jco-transpile"] as const;

const unquote = (text: string): string => text.replace(/^'(.*)'$/, "$1");

/** The entries of `snapshots:` of the pnpm lockfile `lockfile` that `names` (dependencies of the
 * root package) reach, sorted. Throws if one is missing: a new lockfile format must fail, not give
 * a key with fewer inputs. */
export function lockedPackages(lockfile: string, names: ReadonlyArray<string>): string {
  const rootLines = (/^importers:\n\n {2}\.:\n([\s\S]*?)\n\n/m.exec(lockfile)?.[1] ?? "").split("\n");
  const snapshots = new Map<string, string>();
  for (const block of (lockfile.split(/^snapshots:\n/m)[1] ?? "").split(/\n\n(?= {2}\S)/)) {
    const key = /^ {2}(\S.*?):(?: \{\})?$/m.exec(block)?.[1];
    if (key != null) snapshots.set(unquote(key), block.trim());
  }
  const todo = names.map((name) => {
    const quoted = name.startsWith("@") ? `'${name}'` : name;
    const at = rootLines.indexOf(`      ${quoted}:`);
    const version = at < 0 ? undefined : /^ {8}version: (.*)$/.exec(rootLines[at + 2] ?? "")?.[1];
    if (version == null) throw new Error(`pnpm-lock.yaml has no version of ${name} for the root package`);
    return `${name}@${version}`;
  });
  const seen = new Set<string>();
  for (let key = todo.pop(); key != null; key = todo.pop()) {
    if (seen.has(key)) continue;
    const block = snapshots.get(key);
    if (block == null) throw new Error(`pnpm-lock.yaml has no snapshot of ${key}`);
    seen.add(key);
    for (const [, name = "", version = ""] of block.matchAll(/^ {6}(\S+): (\S+)$/gm)) {
      // An alias gives the whole key (`<name>@<version>`); else the version follows the name.
      todo.push(/^\d/.test(version) ? `${unquote(name)}@${version}` : unquote(version));
    }
  }
  return [...seen]
    .toSorted()
    .map((key) => snapshots.get(key))
    .join("\n\n");
}

/** The cache key of the components: the same files (paths and bytes) give the same key. */
export function componentsCacheKey(files: ReadonlyArray<{ path: string; bytes: Uint8Array }>): string {
  const hash = createHash("sha256");
  for (const file of files.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    hash.update(file.path).update("\0");
    hash.update(createHash("sha256").update(file.bytes).digest("hex")).update("\n");
  }
  return `components-${hash.digest("hex")}`;
}
