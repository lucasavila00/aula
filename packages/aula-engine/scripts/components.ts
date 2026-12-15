// The one list of the folders that `engine-build.ts` writes, and of the files that its output
// comes from. The engine build writes to these folders, and CI caches these folders under a key
// made from these files (`components-cache.ts`), so the two cannot name different folders.
import { createHash } from "node:crypto";

/** The output folder of each component, from the root of the checkout. */
export const COMPONENT_OUTPUTS = {
  engine: "packages/aula-engine/src/generated",
  renderer: "packages/aula-cli/src/generated",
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
  "pnpm-lock.yaml",
] as const;

/** The cache key of the components: the same files (paths and bytes) give the same key. */
export function componentsCacheKey(files: ReadonlyArray<{ path: string; bytes: Uint8Array }>): string {
  const hash = createHash("sha256");
  for (const file of files.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    hash.update(file.path).update("\0");
    hash.update(createHash("sha256").update(file.bytes).digest("hex")).update("\n");
  }
  return `components-${hash.digest("hex")}`;
}
