// The one list of the folders that `engine-build.ts` writes, and of the files and npm packages
// that its output comes from. The engine build writes to these folders, and CI caches these
// folders under a key made from these inputs (`components-cache.ts`), so the two cannot name
// different folders.
import { createHash } from "node:crypto";

/** The output folders of the engine build, from the root of the checkout. */
export const COMPONENT_OUTPUTS = {
  engine: "packages/aula-engine/src/generated",
  // Not a component: the pages and the actions of aula-cloud as TypeScript, from crates/aula-cloud-contract.
  cloud: "packages/aula-cloud-client/src/generated",
} as const;

/** The files that the components come from, as globs from the root of the checkout. */
export const COMPONENT_INPUTS = [
  "crates/**",
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  ".cargo/config.toml",
  "packages/aula-engine/scripts/engine-build.ts",
  "packages/aula-engine/scripts/components.ts",
  "packages/aula-engine/scripts/rust-licenses.ts",
  "packages/aula-engine/licenses/**",
  "packages/aula-engine/beff.json",
  "packages/aula-engine/src/parsers.ts",
] as const;

/** The npm packages that the engine build uses (`engine-build.ts`). The key has their locked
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
      // An alias gives the whole key (`typescript@6.0.3`); else the version follows the name.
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
