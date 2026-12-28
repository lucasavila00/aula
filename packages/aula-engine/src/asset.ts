// The files that a video or a kit gives aula (#922, #1127): a picture of `m.Image`, a clip of
// `embed`, a font of `theme.picture.fonts`. A file is an ES import, as in Vite:
//
//   import logo from "./brand/logo.svg";
//
// The specifier starts at the folder of the file that has the import: the module system finds the
// file, in a video and in a kit. Each module loader of aula has one rule for an import of a file
// with an extension of `ASSET_EXTENSIONS`: its module is `assetModule`, whose default export is an
// `Asset`, the file as the loader names it (the name of a stack frame of that file). The loaders
// are the loader of the aula program (crates/aula-runtime/src/load.rs, which has the errors of an import)
// and the plugin of the tests.
//
// The host names the file from the project of the run (`Host.name`), and reads it by the name of the loader (`Host.media`).
// `resolveAsset` has the engine check the kind and the size of the file for its use (`check-file`)
// before the read; each of its errors is at the line of the use.

import type { Capabilities } from "@beff/diy";

import { type Either, fault } from "./errors.ts";
import { FILE_USES } from "./generated/constants.ts";
import { getEngine } from "./load.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import type { Diagnostic, Location } from "./generated/interfaces/aula-engine-types.js";
import type { ClipFile } from "./generated/interfaces/aula-engine-engine.js";
import type { ClipSource, MediaSource, StackFrame } from "./run.ts";

/** The key of the mark of an asset (`Symbol.for`): a loader makes the module of a file
 * (`assetModule`) apart from this module, with the same mark. */
const MARK = "aula.asset";

/** A file of the video or of a kit: the default export of an import of the file (`import logo
 * from "./brand/logo.svg"`). `m.Image`, `embed` and the fonts of a theme take it. */
export interface Asset {
  /** The file, as the module loader names it: in a command, its real path from the folder of `aula.json`. */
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

/** What takes a file: `m.Image`, the clip of an `embed`, the `image` of an `embed`, or a font of
 * a theme. */
export type AssetUse = (typeof FILE_USES)[number]["use"];

/** The extensions of the files that `use` takes. */
const extensionsOf = (use: AssetUse): readonly string[] =>
  FILE_USES.flatMap((one) => (one.use === use ? one.extensions : []));

/** The extensions of the files that a scene can load: the pictures, the clips and the fonts. An
 * import of a file with one of them gives an asset (`assetModule`). */
export const ASSET_EXTENSIONS: readonly string[] = [...new Set(FILE_USES.flatMap((one) => one.extensions))];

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

/** True when `use` takes the file `path`, by its extension (in any case). */
export const takesFile = (use: AssetUse, path: string): boolean => extensionsOf(use).includes(extension(path));

/** What `resolveAsset` needs of the host (`Host` in run.ts). */
interface AssetHost {
  frames(error: Error): readonly StackFrame[];
  name(file: string): string | undefined | null;
  media?: ((path: string) => MediaSource | undefined | null) | null | undefined;
  clips?: ClipSource | null | undefined;
}

/** A resolved file: the file, its name in the messages, and what the host reads of it. */
export interface ResolvedAsset {
  /** The file, as the module loader names it (`Asset.file`). */
  readonly file: string;
  /** The name in the messages (`Host.name`): nothing finds a file by it. */
  readonly path: string;
  /** The bytes of a picture or a font. */
  read(): Uint8Array;
  /** The kind and the length of a clip (`ClipSource.clip`). */
  clip(withImage: boolean): Either<Diagnostic, ClipFile>;
  /** The check of the picture of a sound (`ClipSource.clipImage`). */
  clipImage(): Either<Diagnostic, null>;
  /** `d`, an error of this file that the engine found (with no place), at the line of the use. */
  at(d: Diagnostic): Diagnostic;
}

/** Where a file is used: the host, and the places that the errors name. */
export interface AssetPlace {
  host: AssetHost;
  /** More places for each error: the project of the title card. */
  related: readonly { label: string; location: Location }[];
  /** The file of the run when no frame of a use is a file of the user (a use in aula's own
   * code): the chapter file, or `aula.json` for the title card. */
  fallback: Location | undefined | null;
}

/** The files of aula's own modules: a frame in them is never the line of a use. */
const OWN = [new Error("asset.ts")];

/** Adds the file of a module of aula: its frames are never the line of a use. */
export function ownModule(mark: Error): void {
  OWN.push(mark);
}

/** The first frame of `call` in a file of the user, with its name. */
function frameOf(host: AssetHost, call: Error): { frame: StackFrame; name: string } | undefined | null {
  const own = new Set(OWN.map((mark) => host.frames(mark)[0]?.file));
  for (const frame of host.frames(call)) {
    if (own.has(frame.file)) continue;
    const name = host.name(frame.file);
    if (name != null) return { frame, name };
  }
  return undefined;
}

/** The name of the file of `value` from the project of the run, for a message: the value itself as a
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

/** The file of `value` (an asset) that `use` takes at the call `used` (none: the fallback of `place`): the resolved file, or
 * the error at the line of the call. The engine checks its kind for the use, that it is
 * there, and its size, before the read. */
export function resolveAsset(
  capabilities: Capabilities<RunStorageCapability>,
  place: AssetPlace,
  value: unknown,
  used: Error | null | undefined,
  use: AssetUse,
): ResolvedAsset | Diagnostic {
  const { host } = place;
  const from = used == null ? null : frameOf(host, used);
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
  const source = host.media?.(value.file);
  const at = (d: Diagnostic): Diagnostic => fail(d.code ?? "asset-file", d.message, d.hint);
  const problem = getEngine(capabilities).engine.checkFile(use, path, source == null ? null : BigInt(source.size));
  if (problem != null) return at(problem);
  if (source == null) return fault(`no file ${path} after its check`);
  const { file } = value;
  const clips = (): ClipSource => host.clips ?? fault(`the host reads no clip, and an embed has ${path}`);
  return {
    file,
    path,
    read: () => source.read(),
    clip: (withImage) => clips().clip(file, withImage),
    clipImage: () => clips().clipImage(file),
    at,
  };
}

/** True when a value is a diagnostic, not a resolved file. */
export const isDiagnostic = (value: ResolvedAsset | Diagnostic): value is Diagnostic => "severity" in value;
