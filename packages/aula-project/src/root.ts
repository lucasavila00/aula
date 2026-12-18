// The root of a folder, as its `aula.json` declares (#1427, #1435, #1433, #1589): only the
// `aula.json` of that folder counts, with no search of its parents. The folder of `aula.json` is the root; the file names its entry module and its theme module,
// paths relative to it. The `theme` field also takes a package specifier (#1444): a value that
// does not start with `./` or `../` is resolved like an import from the folder of the file, by
// the resolver the host of Node gives (`ResolveSpecifier`; `./node` provides one), never a path
// of this module. With no `aula.json` in the folder, the caller throws `no-aula-json`.

import path from "node:path";

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import type { NarrationCatalog, NarrationLanguage } from "@beff/aula";
import type { FsCapability } from "aula-voice/node";

import {
  type AssetsCapability,
  type Either,
  error,
  getCatalogMemoized,
  Problems,
  type RunStorageCapability,
  taggedLanguage,
} from "aula-engine";
import { type AulaJsonBundle, Parsers } from "./parsers.ts";
import { notALanguage } from "./bundle.ts";
import { attempt } from "./pool.ts";
import { isThemeSpecifier } from "./workspace.ts";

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
  /** What `aula site --copy-assets` bundles (#1560): the `bundle` field of `aula.json`, or null
   * when it has none. */
  bundle: AulaJsonBundle | null | undefined;
  /** The `warningsAreErrors` field of `aula.json`, false when it has none: `aula check` reports
   * each warning of every video of the root as an error. */
  warningsAreErrors: boolean;
}

/** What the capabilities of a read of `aula.json` have: the files, and the catalog of the engine. */
type RootCapabilities = Capabilities<AssetsCapability | FsCapability | RunStorageCapability>;

/** The tags of the languages of `catalog`, as a hint lists them: `"en", "pt-BR" or "es"`. */
function tagList(catalog: NarrationCatalog): string {
  const tags = catalog.languages.map((row) => JSON.stringify(row.tag));
  return tags.length < 2 ? tags.join("") : `${tags.slice(0, -1).join(", ")} or ${tags.at(-1) ?? ""}`;
}

/** The `bad-aula-json` error of an `aula.json` that is not
 * `{"entry": "<module>", "theme": "<module>", "language": "<tag>"}` (a tag of `catalog`). */
function badAULAJson(shown: string, reason: string, catalog: NarrationCatalog): Problems {
  return new Problems([
    error(`${shown}: ${reason}`, {
      code: "bad-aula-json",
      location: { file: shown, line: 1, col: 0 },
      hint: `aula.json has the fields {"entry": "./video.ts", "theme": "./theme.ts", "language": "en"}; "language" is ${tagList(catalog)}`,
    }),
  ]);
}

/** The `bad-entry` error of a `theme` specifier (#1444) that no resolver resolves from the
 * folder of its `aula.json`: the specifier as written is named, never a resolved path; `reason`
 * is why the resolver did not resolve it. */
function unresolvedTheme(
  shown: string,
  folderShown: string,
  specifier: string,
  reason?: string | null | undefined,
): Problems {
  const hint = `install the package that provides the theme, or fix the theme field of aula.json`;
  return new Problems([
    error(`${shown} declares theme "${specifier}", but it cannot be resolved from ${folderShown}`, {
      code: "bad-entry",
      location: { file: shown, line: 1, col: 0 },
      hint: reason == null || reason === "" ? hint : `${reason}; ${hint}`,
    }),
  ]);
}

/** The declared root of the `aula.json` at `file` in `folder`, named from `root` (the working
 * directory). Throws `bad-aula-json` when the file is not exactly the fields `entry` and
 * `theme` (both strings) and `language` (`"en"`, `"pt-BR"` or `"es"`), and `bad-entry` when a
 * `theme` specifier does not resolve. */
async function declared(
  capabilities: RootCapabilities,
  root: string,
  folder: string,
  file: string,
  resolveSpecifier?: ResolveSpecifier | null | undefined,
): Promise<DeclaredRoot> {
  const shown = path.relative(root, file) || file;
  const catalog = await getCatalogMemoized(capabilities);
  const read = await attempt(Promise.resolve().then(() => capabilities.fs.readFileSync(file, "utf8")));
  if (read._tag === "Left") throw badAULAJson(shown, "cannot be read", catalog);
  const json = await attempt(Promise.resolve().then(() => JSON.parse(read.right) as unknown));
  if (json._tag === "Left") throw badAULAJson(shown, "invalid JSON", catalog);
  const parsed = Parsers.AulaJson.safeParse(json.right, { disallowExtraProperties: true });
  if (!parsed.success) throw badAULAJson(shown, printErrors(parsed.errors), catalog);
  const language = taggedLanguage(catalog, parsed.data.language);
  if (language == null) throw badAULAJson(shown, notALanguage(catalog, parsed.data.language), catalog);
  // A wrong id of `bundle.voices`: the error lists every known id, not the first few.
  const voices = parsed.data.bundle?.voices;
  const listed = voices === "all" ? [] : (voices ?? []);
  const ids = catalog.voices.map((voice) => voice.id);
  const unknown = listed.findIndex((id) => !ids.includes(id));
  if (unknown >= 0) {
    const at = `(bundle.voices[${String(unknown)}]) expected a voice id, received: ${JSON.stringify(listed[unknown])}`;
    const known = `bundle.voices is "all" or a list of these voice ids: ${ids.join(", ")}`;
    throw badAULAJson(shown, `${at}; ${known}`, catalog);
  }
  const themeWritten = parsed.data.theme;
  const themeSpecifier = isThemeSpecifier(themeWritten) ? themeWritten : undefined;
  let theme: string;
  if (themeSpecifier == null) {
    theme = path.resolve(folder, themeWritten);
  } else {
    // A resolver that fails resolves nothing: the specifier is named, not its failure.
    if (resolveSpecifier == null) {
      throw unresolvedTheme(shown, path.relative(root, folder) || ".", themeSpecifier);
    }
    const resolved = await resolveSpecifier(folder, themeSpecifier);
    if (resolved._tag === "Left") {
      throw unresolvedTheme(shown, path.relative(root, folder) || ".", themeSpecifier, resolved.left);
    }
    theme = path.isAbsolute(resolved.right) ? resolved.right : path.resolve(folder, resolved.right);
  }
  return {
    folder,
    file,
    entry: path.resolve(folder, parsed.data.entry),
    entryWritten: parsed.data.entry,
    theme,
    themeWritten,
    themeSpecifier,
    language,
    bundle: parsed.data.bundle,
    warningsAreErrors: parsed.data.warningsAreErrors ?? false,
  };
}

/** The `bad-entry` error of the entry or theme module `declared` names when it does not exist,
 * named from `root` (the working directory). A theme specifier (#1444) is named as written,
 * never by the path it resolved to. */
export function missingModuleError(root: string, found: DeclaredRoot, kind: "entry" | "theme"): Problems {
  const shown = (at: string): string => path.relative(root, at) || at;
  const written = kind === "entry" ? found.entryWritten : found.themeWritten;
  const module = kind === "entry" ? found.entry : found.theme;
  const missing =
    kind === "theme" && found.themeSpecifier != null ? `but it does not exist` : `but ${shown(module)} does not exist`;
  return new Problems([
    error(`${shown(found.file)} declares ${kind} "${written}", ${missing}`, {
      code: "bad-entry",
      location: { file: shown(found.file), line: 1, col: 0 },
      hint: `create the ${kind} module, or fix the ${kind} field of aula.json`,
    }),
  ]);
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
  return await declared(capabilities, root, dir, file, resolveSpecifier);
}
