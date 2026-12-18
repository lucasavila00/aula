// The root of a folder, as its `aula.json` declares (#1427, #1435, #1433, #1589): only the
// `aula.json` of that folder counts, with no search of its parents. The folder of `aula.json` is the root; the file names its entry module and its theme module,
// paths relative to it. The `theme` field also takes a package specifier (#1444): a value that
// does not start with `./` or `../` is resolved like an import from the folder of the file, by
// the resolver the host of Node gives (`ResolveSpecifier`; `./node` provides one), never a path
// of this module. With no `aula.json` in the folder, the caller throws `no-aula-json`. The
// engine checks the text of the file (`aula-json` of its `site` interface).

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { NarrationLanguage } from "@beff/aula";
import type { FsCapability } from "aula-voice/node";

import {
  type AssetsCapability,
  type Either,
  engineCall,
  type EngineClient,
  getEngineMemoized,
  Problems,
  type RunStorageCapability,
} from "aula-engine";
import { attempt } from "./pool.ts";

/** Resolves a package specifier of a `theme` field (#1444) like an import from `folder` (the
 * folder of `aula.json`): the absolute path of its module, or a `Left` with why it does not
 * resolve. The host of Node gives one (`./node`); a test gives a plain fake. */
export type ResolveSpecifier = (folder: string, specifier: string) => Promise<Either<string, string>>;

/** The `aula.json` that governs a folder: the file, its folder (the declared root), and the
 * entry and theme modules it declares (absolute paths, with the paths as written). */
export interface DeclaredRoot {
  /** The folder that holds `aula.json` (absolute): the root folder. */
  folder: string;
  /** The `aula.json` file (absolute). */
  file: string;
  /** The entry module (absolute): the `entry` field, resolved from the folder of the file. */
  entry: string;
  /** The `entry` field as written in `aula.json`. */
  entryWritten: string;
  /** The theme module (absolute): the `theme` field resolved from the folder of the file as a
   * relative path, or resolved as a package specifier (`themeSpecifier`) when it is one. */
  theme: string;
  /** The `theme` field as written in `aula.json`. */
  themeWritten: string;
  /** The `theme` field as a package specifier (#1444), when it does not start with `./` or
   * `../`; undefined for a relative path. The bundle imports this specifier as written. */
  themeSpecifier: string | undefined | null;
  /** The language of the narration: the required `language` field of `aula.json` (#1429,
   * #1449, #1418). Every video of the root has this language. */
  language: NarrationLanguage;
  /** What `aula site --copy-assets` bundles (#1560): the `bundle` field of `aula.json`, or
   * undefined when it has none. */
  bundle: { voices: "all" | string[] } | null | undefined;
  /** The `warningsAreErrors` field of `aula.json`, false when it has none: `aula check` reports
   * each warning of every video of the root as an error. */
  warningsAreErrors: boolean;
}

/** What the capabilities of a read of `aula.json` have: the files, and the engine of the run. */
type RootCapabilities = Capabilities<AssetsCapability | FsCapability | RunStorageCapability>;

/** The `bad-entry` diagnostic of a `theme` specifier (#1444) that no resolver resolves from the
 * folder of its `aula.json`: the specifier as written is named, never a resolved path; `reason`
 * is why the resolver did not resolve it. */
function unresolvedTheme(
  engine: EngineClient,
  shown: string,
  folderShown: string,
  specifier: string,
  reason?: string | null | undefined,
): Problems {
  const diagnostic = engine.site.unresolvedTheme(shown, folderShown, specifier);
  if (reason == null || reason === "") return new Problems([diagnostic]);
  const hint = diagnostic.hint;
  const hintWithReason = hint == null || hint === "" ? reason : `${reason}; ${hint}`;
  return new Problems([{ ...diagnostic, hint: hintWithReason }]);
}

/** The root that the `aula.json` of `folder` (absolute) declares, or null when the folder has
 * none. `root` is the working directory: the paths of its errors are named from it. Throws
 * `bad-aula-json` for a malformed file and `bad-entry` for a `theme` specifier that
 * `resolveSpecifier` (the host resolver of `./node` by default there) cannot resolve. */
export async function declaredRoot(
  capabilities: RootCapabilities,
  root: string,
  folder: string,
  resolveSpecifier?: ResolveSpecifier | null | undefined,
): Promise<DeclaredRoot | null | undefined> {
  const dir = path.resolve(folder);
  const file = path.join(dir, "aula.json");
  if (!capabilities.fs.existsSync(file)) return null;
  const shown = path.relative(root, file) || file;
  const read = await attempt(Promise.resolve().then(() => capabilities.fs.readFileSync(file, "utf8")));
  const engine = await getEngineMemoized(capabilities);
  const parsed = engineCall(engine, () =>
    engine.site.aulaJson(shown, read._tag === "Right" ? read.right : undefined),
  );
  if (parsed._tag === "Left") throw new Problems([parsed.left]);
  const { entry, theme: themeWritten, themeIsPackage, language, bundleVoices, warningsAreErrors } = parsed.right;
  const themeSpecifier = themeIsPackage ? themeWritten : undefined;
  let theme: string;
  if (themeSpecifier == null) {
    theme = path.resolve(dir, themeWritten);
  } else {
    // A resolver that fails resolves nothing: the specifier is named, not its failure.
    const folderShown = path.relative(root, dir) || ".";
    if (resolveSpecifier == null) throw unresolvedTheme(engine, shown, folderShown, themeSpecifier);
    const resolved = await resolveSpecifier(dir, themeSpecifier);
    if (resolved._tag === "Left") {
      throw unresolvedTheme(engine, shown, folderShown, themeSpecifier, resolved.left);
    }
    theme = path.isAbsolute(resolved.right) ? resolved.right : path.resolve(dir, resolved.right);
  }
  let bundle: { voices: "all" | string[] } | undefined;
  if (bundleVoices == null) bundle = undefined;
  else if (bundleVoices.tag === "all") bundle = { voices: "all" };
  else bundle = { voices: bundleVoices.val };
  return {
    folder: dir,
    file,
    entry: path.resolve(dir, entry),
    entryWritten: entry,
    theme,
    themeWritten,
    themeSpecifier,
    language,
    bundle,
    warningsAreErrors,
  };
}
