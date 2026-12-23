// The repository of a folder, as its `aula.json` declares (#1427, #1435, #1433, #1589): only the
// `aula.json` of that folder counts, with no search of its parents. The folder of `aula.json` is the repository; the file names its entry module and its theme module,
// paths relative to it. The `theme` field also takes a package specifier (#1444): a value that
// does not start with `./` or `../` is left as a specifier for the bundler to resolve, never a path
// of this module. With no `aula.json` in the folder, the caller throws `no-aula-json`. The
// site crate checks the text of the file (`aulaJson` of `Site`).

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { NarrationLanguage } from "@beff/aula";
import type { FsCapability } from "aula-voice/program";

import { Problems, settled } from "aula-engine";

import type { SiteCapability } from "./site.ts";

/** The `aula.json` that governs a folder: the file, its folder (the declared repository), and the
 * entry and theme modules it declares (absolute paths, with the paths as written). */
export interface DeclaredRepository {
  /** The folder that holds `aula.json` (absolute): the repository folder. */
  folder: string;
  /** The `aula.json` file (absolute). */
  file: string;
  /** The entry module (absolute): the `entry` field, resolved from the folder of the file. */
  entry: string;
  /** The `entry` field as written in `aula.json`. */
  entryWritten: string;
  /** The theme module (absolute): the `theme` field resolved from the folder of the file as a
   * relative path, or null when it is a package specifier (`themeSpecifier`). */
  theme: string | null | undefined;
  /** The `theme` field as written in `aula.json`. */
  themeWritten: string;
  /** The `theme` field as a package specifier (#1444), when it does not start with `./` or
   * `../`; undefined for a relative path. The bundle imports this specifier as written. */
  themeSpecifier: string | undefined | null;
  /** The language of the narration: the required `language` field of `aula.json` (#1429,
   * #1449, #1418). Every video of the repository has this language. */
  language: NarrationLanguage;
  /** What `aula build --copy-cdn` bundles (#1560): the `bundle` field of `aula.json`, or
   * undefined when it has none. */
  bundle: { voices: "all" | readonly string[] } | null | undefined;
  /** The `warningsAreErrors` field of `aula.json`, false when it has none: `aula check` reports
   * each warning of every video of the repository as an error. */
  warningsAreErrors: boolean;
  /** The `cloud` field of `aula.json`: the URL of the aula-cloud install that the hosted files
   * come from, with no `/` at its end; undefined when it has none (aula's host). */
  cloud: string | null | undefined;
}

/** The repository that the `aula.json` of `folder` (absolute) declares, or null when the folder has
 * none. `repository` is the working directory: the paths of its errors are named from it. Throws
 * `bad-aula-json` for a malformed file. A `theme` package specifier is not resolved here: the
 * bundler resolves it, and a missing one is its error. */
export async function declaredRepository(
  capabilities: Capabilities<FsCapability | SiteCapability>,
  repository: string,
  folder: string,
): Promise<DeclaredRepository | null | undefined> {
  const dir = path.resolve(folder);
  const file = path.join(dir, "aula.json");
  if (!capabilities.fs.existsSync(file)) return null;
  const shown = path.relative(repository, file) || file;
  const text = await settled(capabilities.fs.readFile(file, "utf8"));
  const parsed = capabilities.site.aulaJson(shown, text._tag === "Right" ? text.right : null);
  if (parsed._tag === "Left") throw new Problems([parsed.left]);
  const { entry, theme: themeWritten, themeIsPackage, language, bundleVoices, warningsAreErrors, cloud } = parsed.right;
  const themeSpecifier = themeIsPackage ? themeWritten : undefined;
  const theme = themeSpecifier == null ? path.resolve(dir, themeWritten) : null;
  let bundle: { voices: "all" | readonly string[] } | null | undefined;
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
    cloud,
  };
}
