// The bundle of a repository. The native code of the aula program makes it with Rolldown (`host.bundle`,
// crates/aula-build/src/bundle.rs): from the entry module, it follows the imports in the files of a folder,
// strips the types, and writes ES modules with their source maps, split at each `import()` (ADR 16).
// `@beff/aula` and `@beff/aula-method` stay external: each host gives them the URL of its module, so every
// bundle shares one engine.
//
// The bundle has the entry module that `aula.json` names, and the modules that it imports: a video
// (`AulaVideo`) or a playlist (`AulaPlaylist`). No folder is scanned.

import type { Capabilities, Capability } from "@beff/diy";

import { type Diagnostic, type Either, error, PROVIDE } from "aula-engine";
import type { BundleInput, RepositoryBundle } from "aula-engine/site";

import { BROWSER_TARGETS } from "./browsers.ts";

/** Bundles a repository. A Left has the errors of its code. */
export type Bundle = (input: BundleInput) => Promise<Either<Diagnostic[], RepositoryBundle>>;
export type BundleCapability = Capability<"bundle", Bundle>;

/** Bare specifiers and the URLs of their modules. */
export type ImportMap = Readonly<Record<string, string>>;

/** The packages that the player provides: external in every bundle. */
const PROVIDED: readonly string[] = ["@beff/aula", "@beff/aula-method"];

/** The names by which a bundle imports the packages that the player provides. Each host
 * links them to its own module URLs when it writes the files (`linkBundle` of `Site`). */
export const PROVIDED_IMPORTS: ImportMap = Object.fromEntries(PROVIDED.map((name) => [name, `${PROVIDE}${name}`]));

/** The start of the name of a source in the source maps of a bundle, before its path from the root. */
export const SOURCE_PREFIX = "tree:";

/** The entry module of a repository, which is no file: its path from the root of the tree, and its text;
 * and the folder of `aula.json` from the root: `""` for the root. */
export type RepositoryEntry = Pick<BundleInput, "entry" | "text" | "folder">;

/** Bundles the module `entry` with the modules that it imports. `root` is the absolute path of the root of the
 * tree: the folder that has the repository and its packages. */
export const bundleRepository = (
  capabilities: Capabilities<BundleCapability>,
  root: string,
  entry: RepositoryEntry,
): Promise<Either<Diagnostic[], RepositoryBundle>> =>
  capabilities.bundle({ root, ...entry, provided: PROVIDED, browsers: BROWSER_TARGETS });

/** The folder of a path from the root. */
export function dirname(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

/** The error of a folder with no `aula.json`. */
export const noAulaJson = (folder: string): Diagnostic =>
  error(`no aula.json in ${folder}`, {
    code: "no-aula-json",
    hint: `create ${folder}/aula.json: {"entry": "./video.ts", "theme": "./theme.ts", "language": "en"}. "entry" names the module whose default export is AulaVideo(...) or AulaPlaylist(...).`,
  });

/** The hint of an entry module whose default export is not a video or a playlist. */
export const ENTRY_HINT =
  "write `export default AulaVideo({ id, title, music, chapters })`, `export default AulaPlaylist({ id, title, videos })` or `export default AulaLibrary({ id, title, playlists })`";
