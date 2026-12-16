// The files that a video or a kit gives aula (#922, #1127): a picture of `m.Image`, a clip of
// `embed`, a font of `theme.picture.fonts`. A file is an ES import, as in Vite or esbuild:
//
//   import logo from "./brand/logo.svg";
//
// The specifier starts at the folder of the file that has the import: the module system finds the
// file, in a video and in a kit. Each module loader of aula has one rule for an import of a file
// with an extension of `ASSET_EXTENSIONS`: its module is `assetModule`, whose default export is an
// `Asset`, the file as the loader names it (the name of a stack frame of that file). The loaders
// are the hooks of the CLI in Node (`aula check`, `preview`, `export`), the plugin of the bundler
// (`aula web`, `aula site`), and the plugin of the tests. The same functions give their errors: a
// file that is not there (`missingFile`) and a file that is neither a module nor an asset
// (`unknownFile`), at the line of the import.
//
// The host names the file from the root of the run (`Host.name`) and reads it (`Host.media`).
// `resolveAsset` checks the kind of the file for its use and reads it; each of its errors is at
// the line of the use.

import { AulaError } from "./errors.ts";
import type { Diagnostic, Location } from "./generated/interfaces/aula-engine-types.js";
import type { MediaSource, StackFrame as Frame } from "./run.ts";

/** The key of the mark of an asset (`Symbol.for`): a loader makes the module of a file
 * (`assetModule`) apart from this module, with the same mark. */
const MARK = "aula.asset";

/** A file of the video or of a kit: the default export of an import of the file (`import logo
 * from "./brand/logo.svg"`). `m.Image`, `embed` and the fonts of a theme take it. */
export interface Asset {
  /** The file, as the module loader names it: an absolute path in Node, a path from the root of
   * the bundle in the web app. */
  readonly file: string;
}

/** The asset of `file`, as a module loader names it. The loaders make the same value in the
 * module of the file (`assetModule`); a test makes it with this. */
export function fileAsset(file: string): Asset {
  return Object.freeze({ file, [Symbol.for(MARK)]: true });
}

/** The source of the module of the file `file` (as the loader names it): its default export is
 * the asset of the file (`fileAsset`). Every module loader of aula gives it for an import of a file
 * with an extension of `ASSET_EXTENSIONS`. */
export function assetModule(file: string): string {
  return `export default Object.freeze({ file: ${JSON.stringify(file)}, [Symbol.for(${JSON.stringify(MARK)})]: true });\n`;
}

/** True for an asset: the default export of an import of a file. */
export function isAsset(value: unknown): value is Asset {
  return (
    typeof value === "object" &&
    value != null &&
    Reflect.get(value, Symbol.for(MARK)) === true &&
    typeof Reflect.get(value, "file") === "string"
  );
}

/** The extensions of the files that a scene can load: the pictures, the clips and the fonts. An
 * import of a file with one of them gives an asset (`assetModule`). */
export const ASSET_EXTENSIONS = ["mp4", "webm", "wav", "mp3", "png", "jpg", "jpeg", "webp", "gif", "svg", "ttf", "otf"];

/** The extension of the file `path`, in lowercase ("" for none). */
const extension = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
};

/** True when `path` names a file that a scene can load (`ASSET_EXTENSIONS`, in any case). */
export function isAssetFile(path: string): boolean {
  return ASSET_EXTENSIONS.includes(extension(path));
}

/** The extensions of the modules that aula imports. */
const MODULE_EXTENSIONS = ["ts", "mts", "cts", "js", "mjs", "cjs", "json"];

/** True when `path` names a module (`MODULE_EXTENSIONS`). */
export function isModuleFile(path: string): boolean {
  return MODULE_EXTENSIONS.includes(extension(path));
}

/** An error of an import, for a loader: its code, its message and its fix. */
export interface ImportProblem {
  code: "import-missing" | "import-kind";
  message: string;
  hint: string;
}

/** The error of the import of `specifier` when there is no file at `looked` (the path that the
 * loader looked for). */
export function missingFile(specifier: string, looked: string): ImportProblem {
  return {
    code: "import-missing",
    message: `no file ${JSON.stringify(specifier)} (looked for ${looked})`,
    hint: 'add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"',
  };
}

/** The error of the import of `specifier`, a file that is neither a module nor a file that a scene
 * can load. */
export function unknownFile(specifier: string): ImportProblem {
  return {
    code: "import-kind",
    message: `${JSON.stringify(specifier)} is not a module or a file that aula loads`,
    hint: `import a module (${MODULE_EXTENSIONS.map((e) => `.${e}`).join(", ")}) or a file with one of these extensions: ${ASSET_EXTENSIONS.join(", ")}`,
  };
}

/** The place of the import of `specifier` in the module text `source`: the first line that has
 * the specifier in quotes (line and column from 1), or undefined. */
export function importAt(source: string, specifier: string): { line: number; col: number } | undefined | null {
  for (const [index, line] of source.split("\n").entries()) {
    const col = Math.max(line.indexOf(`"${specifier}"`), line.indexOf(`'${specifier}'`));
    if (col >= 0) return { line: index + 1, col: col + 1 };
  }
  return undefined;
}

/** The error of the import of `specifier` in the module `importer` (a file as the stack frames
 * name it), whose text is `source`: at the line of the import, for a module loader to throw. */
export function importError(
  problem: ImportProblem,
  importer: string,
  source: string | undefined | null,
  specifier: string,
): AulaError {
  const { code, message, hint } = problem;
  const place = source == null ? undefined : importAt(source, specifier);
  return new AulaError({ severity: "error", code, message, hint, stack: [], related: [] }, undefined, {
    file: importer,
    line: place?.line ?? 1,
    col: place?.col ?? 1,
  });
}

/** The uses of a file, with the extensions that each takes. */
const USES = {
  "m.Image": {
    extensions: ["png", "jpg", "jpeg", "webp", "gif", "svg"],
    what: "a picture: PNG, JPEG, WebP, GIF or SVG",
  },
  embed: { extensions: ["mp4", "webm", "wav", "mp3"], what: "a clip: MP4 or WebM video, WAV or MP3 sound" },
  "embed image": { extensions: ["png", "jpg", "jpeg"], what: "the picture of a sound: PNG or JPEG" },
  fonts: { extensions: ["ttf", "otf"], what: "a font: TTF or OTF" },
} as const;

/** What takes a file: `m.Image`, the clip of an `embed`, the `image` of an `embed`, or a font of
 * a theme. */
export type AssetUse = keyof typeof USES;

/** What `resolveAsset` needs of the host (`Host` in run.ts). */
interface AssetHost {
  frames(error: Error): readonly Frame[];
  name(file: string): string | undefined | null;
  media?: ((path: string) => MediaSource | undefined | null) | null | undefined;
}

/** A resolved file: its path from the root of the run, its size and its bytes. */
export interface ResolvedAsset {
  /** The path from the root of the run (`node_modules/<name>/…` for a file of a package outside
   * the root). */
  readonly path: string;
  readonly size: number;
  read(): Uint8Array;
  /** An error of this file (its content, or its kind for the use), at the line of the use. */
  fail(code: string, message: string, hint?: string | null | undefined): Diagnostic;
  /** `d`, an error of this file that the engine found (with no place), at the line of the use. */
  at(d: Diagnostic): Diagnostic;
}

/** Where a file is used: the host, and the places that the errors name. */
export interface AssetPlace {
  host: AssetHost;
  /** More places for each error: the project of the title card. */
  related: readonly { label: string; location: Location }[];
  /** The file of the run when no frame of a use is a file of the user (a use in aula's own
   * code): the chapter file, or the project file for the title card. */
  fallback: Frame | undefined | null;
}

/** The files of aula's own modules: a frame in them is never the line of a use. */
const OWN = [new Error("asset.ts")];

/** Adds the file of a module of aula: its frames are never the line of a use. */
export function ownModule(mark: Error): void {
  OWN.push(mark);
}

/** The first frame of `call` in a file of the user, with its name. */
function frameOf(host: AssetHost, call: Error): { frame: Frame; name: string } | undefined | null {
  const own = new Set(OWN.map((mark) => host.frames(mark)[0]?.file));
  for (const frame of host.frames(call)) {
    if (own.has(frame.file)) continue;
    const name = host.name(frame.file);
    if (name != null) return { frame, name };
  }
  return undefined;
}

/** The name of the file of `value` from the root of the run, for a message: the value itself as a
 * string when it is not an asset. */
export function assetName(host: Pick<AssetHost, "name">, value: unknown): string {
  return isAsset(value) ? (host.name(value.file) ?? value.file) : String(value);
}

/** The error of `value`, given to `use` in place of an imported file: its message and its fix,
 * with the import of the path when `value` is a string. */
export function notAsset(use: string, value: unknown): { message: string; hint: string } {
  const path = typeof value === "string" && value.trim() !== "" ? value : "pictures/shot.png";
  const specifier = path.startsWith(".") ? path : `./${path}`;
  const what =
    typeof value === "string" ? `the string ${JSON.stringify(value)}` : value == null ? "null" : typeof value;
  return {
    message: `${use}: give an imported file, not ${what}`,
    hint: `import the file at the top of the module, and give its default export: import file from ${JSON.stringify(specifier)}`,
  };
}

/** The file of `value` (an asset) that `use` takes at the call `used`: the resolved file, or the
 * error at the line of the call. */
export function resolveAsset(
  place: AssetPlace,
  value: unknown,
  used: Error,
  use: AssetUse,
): ResolvedAsset | Diagnostic {
  const { host } = place;
  const from = frameOf(host, used);
  const fallback = place.fallback;
  const location: Location | undefined | null =
    from != null
      ? { file: from.name, line: from.frame.line, col: from.frame.col }
      : fallback == null
        ? undefined
        : { file: host.name(fallback.file) ?? fallback.file, line: fallback.line, col: fallback.col };
  const fail = (code: string, message: string, hint?: string | null | undefined): Diagnostic => ({
    severity: "error",
    code,
    message,
    ...(location == null ? {} : { location }),
    stack: [],
    related: [...place.related],
    ...(hint == null ? {} : { hint }),
  });
  if (!isAsset(value)) {
    const { message, hint } = notAsset(use, value);
    return fail("asset-path", message, hint);
  }
  const path = host.name(value.file) ?? value.file;
  const quoted = JSON.stringify(path);
  const spec = USES[use];
  if (!(spec.extensions as readonly string[]).includes(extension(path))) {
    return fail("asset-kind", `${use}: ${quoted} is not ${spec.what}`, `give ${use} ${spec.what}`);
  }
  const source = host.media?.(path);
  if (source == null) {
    return fail("asset-missing", `${use}: no file ${quoted}`, "add the file, or correct the path of its import");
  }
  const at = (d: Diagnostic): Diagnostic => fail(d.code ?? "asset-file", d.message, d.hint);
  return { path, size: source.size, read: () => source.read(), fail, at };
}

/** True when a value is a diagnostic, not a resolved file. */
export const isDiagnostic = (value: ResolvedAsset | Diagnostic): value is Diagnostic => "severity" in value;
