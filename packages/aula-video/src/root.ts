// The root a folder belongs to, as its `aula.json` declares (#1427, #1435, #1433): the lookup
// walks from the folder given up its parents — never to a parent `index.ts` — and stops at
// the first folder with an `aula.json` (the nearest file wins), after checking that folder
// for one, at the first folder with a `.git` (a file or a folder), or at the filesystem root.
// The folder of `aula.json` is the root; the file names its entry module and its theme module,
// paths relative to it. The `theme` field also takes a package specifier (#1444): a value that
// does not start with `./` or `../` is resolved like an import from the folder of the file, by
// the resolver the host of Node gives (`ResolveSpecifier`; `./node` provides one), never a path
// of this module. The caller refuses a folder that is not that root, so a command
// pointed at a video folder cannot silently run without the root's settings. With no
// `aula.json` found, there is no declared root, no entry or theme module applies, and the
// folder given stands with the `index.ts` convention.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "@beff/aula-narration/node";

import { error, Problems } from "./diagnostics.ts";
import { Parsers } from "./parsers.ts";
import { attempt } from "./pool.ts";

/** Resolves a package specifier of a `theme` field (#1444) like an import from `folder` (the
 * folder of `aula.json`): the absolute path of its module, or undefined when it does not
 * resolve. The host of Node gives one (`./node`); a test gives a plain fake. */
export type ResolveSpecifier = (folder: string, specifier: string) => string | undefined | Promise<string | undefined>;

/** True when the `theme` value `written` is a package specifier (#1444): it does not start
 * with `./` or `../`, so it is resolved like an import, never as a path. */
function isThemeSpecifier(written: string): boolean {
  return !written.startsWith("./") && !written.startsWith("../");
}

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
  themeSpecifier: string | undefined;
  /** The language of the narration (`"pt-BR"`), or undefined for English: the optional
   * `language` field of `aula.json` (#1429). Every video of the root has this language. */
  language: "pt-BR" | undefined;
}

/** The `bad-aula-json` error of an `aula.json` that is not
 * `{"entry": "<module>", "theme": "<module>", "language"?: "pt-BR"}`. */
function badAULAJson(shown: string, reason: string): Problems {
  return new Problems([
    error(`${shown}: ${reason}`, {
      code: "bad-aula-json",
      location: { file: shown, line: 1, col: 0 },
      hint: `aula.json has the fields {"entry": "./index.ts", "theme": "./theme.ts"} and the optional "language": "pt-BR"`,
    }),
  ]);
}

/** The `bad-entry` error of a `theme` specifier (#1444) that no resolver resolves from the
 * folder of its `aula.json`: the specifier as written is named, never a resolved path. */
function unresolvedTheme(shown: string, folderShown: string, specifier: string): Problems {
  return new Problems([
    error(`${shown} declares theme "${specifier}", but it cannot be resolved from ${folderShown}`, {
      code: "bad-entry",
      location: { file: shown, line: 1, col: 0 },
      hint: `install the package that provides the theme, or fix the theme field of aula.json`,
    }),
  ]);
}

/** The declared root of the `aula.json` at `file` in `folder`, named from `root` (the working
 * directory). Throws `bad-aula-json` when the file is not exactly the fields `entry` and
 * `theme` (both strings) and the optional `language` (`"pt-BR"` only), and `bad-entry` when a
 * `theme` specifier does not resolve. */
async function declared(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
  file: string,
  resolveSpecifier?: ResolveSpecifier,
): Promise<DeclaredRoot> {
  const shown = path.relative(root, file) || file;
  const read = await attempt(Promise.resolve().then(() => capabilities.fs.readFileSync(file, "utf8")));
  if (read._tag === "Left") throw badAULAJson(shown, "cannot be read");
  const json = await attempt(Promise.resolve().then(() => JSON.parse(read.right) as unknown));
  if (json._tag === "Left") throw badAULAJson(shown, "invalid JSON");
  const value = json.right;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw badAULAJson(shown, `expected {"entry": "<module>", "theme": "<module>"}`);
  }
  const extra = Object.keys(value).find((key) => key !== "entry" && key !== "theme" && key !== "language");
  if (extra !== undefined) throw badAULAJson(shown, `unexpected field "${extra}"`);
  const language: unknown = Reflect.get(value, "language");
  if (language !== undefined && language !== "pt-BR") {
    throw badAULAJson(shown, `"language" must be "pt-BR" or left out for English; it is ${JSON.stringify(language)}`);
  }
  const parsed = Parsers.AulaJson.safeParse(value);
  if (!parsed.success) {
    const entry: unknown = Reflect.get(value, "entry");
    const theme: unknown = Reflect.get(value, "theme");
    throw badAULAJson(
      shown,
      entry === undefined
        ? `missing "entry"`
        : typeof entry !== "string"
          ? `"entry" must be a string`
          : theme === undefined
            ? `missing "theme"`
            : `"theme" must be a string`,
    );
  }
  const themeWritten = parsed.data.theme;
  const themeSpecifier = isThemeSpecifier(themeWritten) ? themeWritten : undefined;
  let theme: string;
  if (themeSpecifier === undefined) {
    theme = path.resolve(folder, themeWritten);
  } else {
    // A resolver that fails resolves nothing: the specifier is named, not its failure.
    let resolved: string | undefined;
    if (resolveSpecifier !== undefined) {
      const tried = await attempt(Promise.resolve().then(() => resolveSpecifier(folder, themeSpecifier)));
      if (tried._tag === "Right") resolved = tried.right;
    }
    if (resolved === undefined) {
      throw unresolvedTheme(shown, path.relative(root, folder) || ".", themeSpecifier);
    }
    theme = path.isAbsolute(resolved) ? resolved : path.resolve(folder, resolved);
  }
  return {
    folder,
    file,
    entry: path.resolve(folder, parsed.data.entry),
    entryWritten: parsed.data.entry,
    theme,
    themeWritten,
    themeSpecifier,
    language: parsed.data.language,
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
    kind === "theme" && found.themeSpecifier !== undefined
      ? `but it does not exist`
      : `but ${shown(module)} does not exist`;
  return new Problems([
    error(`${shown(found.file)} declares ${kind} "${written}", ${missing}`, {
      code: "bad-entry",
      location: { file: shown(found.file), line: 1, col: 0 },
      hint: `create the ${kind} module, or fix the ${kind} field of aula.json`,
    }),
  ]);
}

/** The root that an `aula.json` declares for `folder` (absolute), or null when the lookup finds
 * none: from `folder` up, the first `aula.json` wins (checked before the `.git` stop of the
 * same folder), and the walk stops after the first folder with a `.git` or at the filesystem
 * root. `root` is the working directory: the paths of its errors are named from it. Throws
 * `bad-aula-json` for a malformed file and `bad-entry` for a `theme` specifier that
 * `resolveSpecifier` (the host resolver of `./node` by default there) cannot resolve. */
export async function declaredRoot(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
  resolveSpecifier?: ResolveSpecifier,
): Promise<DeclaredRoot | null> {
  for (let dir = path.resolve(folder); ;) {
    const file = path.join(dir, "aula.json");
    if (capabilities.fs.existsSync(file)) return await declared(capabilities, root, dir, file, resolveSpecifier);
    if (capabilities.fs.existsSync(path.join(dir, ".git"))) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
