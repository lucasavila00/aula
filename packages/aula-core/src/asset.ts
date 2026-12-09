// The files that a project or a kit names (#922): a picture of `m.Image`, a clip of `embed`, a
// font of `defineProject({ fonts })`. One rule for every path: a path starts at the folder of the
// source file that gives the path to aula. That file is the one that has the call (`asset("…")`,
// or the call that takes the string). The chapter that runs, the working directory and the
// project that uses a kit do not change the result.
//
// A file has an owner root: the project folder for a file of the project, or the package folder
// for a file of a package. A path can use `..`, but it does not leave its owner root. The host
// finds the file of a call from the stack (`Host.frames`), names it (`Host.name`), gives its
// owner root (`Host.owner`) and reads the resolved file (`Host.media`). `resolveAsset` does the
// rest, for each kind of file, and every error is a diagnostic at the line that gave the path.

import { fault } from "./errors.ts";
import type { Diagnostic, Location } from "./generated/interfaces/aula-engine-types.js";
import type { MediaSource } from "./media.ts";
import type { StackFrame as Frame } from "./engine.ts";

const ASSET = Symbol.for("aula.asset");

/** A file of the project or of a kit package. Make it with `asset`. */
export interface Asset {
  /** The path as written: from the folder of the file that has the `asset` call. */
  readonly path: string;
  /** The `asset` call: its stack has the file that gave the path. */
  readonly call: Error;
}

/** A file argument: an asset, or a path from the file that has the call. */
export type AssetPath = string | Asset;

/** The file at `path`, from the folder of the file that has this call. A kit names its own files
 * with it (`asset("./brand/logo.svg")`), and a project gives an asset to a kit to replace a file of
 * the kit. It can be called at the top of a module: it reads no file. */
export function asset(path: string): Asset {
  const call = new Error("asset");
  if (typeof path !== "string") fault("asset: the path must be a string", 'asset("./brand/logo.svg")');
  const made: Asset & { readonly [ASSET]: true } = { path, call, [ASSET]: true };
  return Object.freeze(made);
}

/** The asset of `path` as the call `call` gives it: a string path that a define call takes
 * (`defineSeries({ fonts })`) keeps the folder of the file of that call when it goes to another
 * call. */
export function assetAt(path: string, call: Error): Asset {
  const made: Asset & { readonly [ASSET]: true } = { path, call, [ASSET]: true };
  return Object.freeze(made);
}

/** True for a value that `asset` made. */
export function isAsset(value: unknown): value is Asset {
  return typeof value === "object" && value !== null && ASSET in value;
}

/** The extensions of the files that a scene can load: the pictures, the clips and the fonts. The
 * resolver refuses any other file, and the zip and the site carry each file of a package that has
 * one of them. */
export const ASSET_EXTENSIONS = ["mp4", "webm", "wav", "mp3", "png", "jpg", "jpeg", "webp", "gif", "svg", "ttf", "otf"];

const extension = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
};

/** True when `path` names a file that a scene can load (`ASSET_EXTENSIONS`, in any case). */
export function isAssetFile(path: string): boolean {
  return ASSET_EXTENSIONS.includes(extension(path));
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
 * `defineProject`. */
export type AssetUse = keyof typeof USES;

/** What `resolveAsset` needs of the host (`Host` in run.ts). */
interface AssetHost {
  frames(error: Error): readonly Frame[];
  name(file: string): string | undefined;
  /** The owner root of the source file `file` (a frame's file), as a path from the root of the
   * run ("" for the root), and `file` from the root of the run. Undefined for aula's own files.
   * A host with no packages leaves it out: each file is then in the root. */
  owner?(file: string): { root: string; file: string } | undefined;
  media?(path: string): MediaSource | undefined;
}

/** A resolved file: its path from the root of the run, its size and its bytes. */
export interface ResolvedAsset {
  /** The path from the root of the run (`node_modules/<name>/…` for a file of a package outside
   * the root). */
  readonly path: string;
  /** The path as written. */
  readonly given: string;
  readonly size: number;
  read(): Uint8Array;
  /** An error of this file (its content, or its kind for the call), at the line that gave the
   * path. */
  fail(code: string, message: string, hint?: string): Diagnostic;
}

/** Where a file is resolved: the host, the project folder, and the places that the errors name. */
export interface AssetPlace {
  host: AssetHost;
  /** The project folder, as the host names it ("" for the root of the run), or undefined with
   * no project (`renderScene`). */
  project: string | undefined;
  /** More places for each error: the project of the title card. */
  related: readonly { label: string; location: Location }[];
  /** The file of the run when no frame of a call is a file of the user (a call from aula's own
   * code): the chapter file, or the project file for the title card. */
  fallback: Frame | undefined;
  /** Where a path of `use` started before 0.18 (the folder `from`, inside `root`), for the note
   * of a missing file, or undefined when the old rule had no folder. */
  legacy?(use: AssetUse): { root: string; from: string } | undefined;
}

/** The files of aula's own modules: a frame in them is never the file that gives a path. */
const OWN = [new Error("asset.ts")];

/** Adds the file of a module of aula: its frames are never the file of a call. */
export function ownModule(mark: Error): void {
  OWN.push(mark);
}

/** True when `name` (a path from the root of the run) is in `folder` ("" for the root). */
function inFolder(name: string, folder: string): boolean {
  if (folder === "") return name !== ".." && !name.startsWith("../");
  return name.startsWith(`${folder}/`);
}

const dirname = (name: string): string => {
  const at = name.lastIndexOf("/");
  return at < 0 ? "" : name.slice(0, at);
};

/** The problem of a path as written, or undefined for a path that the rule takes. */
function pathProblem(given: string): string | undefined {
  if (given.trim() === "") return "is an empty path";
  if (/^[a-z][a-z0-9+.-]*:/i.test(given)) return "is a URL: aula plays files of the project and of its packages";
  if (given.startsWith("/"))
    return 'is an absolute path: give a path from the folder of the file, like "./pictures/shot.png"';
  if (given.includes("\\")) return 'has "\\": separate the folders with "/"';
  return undefined;
}

/** `given` from the folder `from`, inside `root` (all paths from the root of the run): the path,
 * or null when it leaves `root`. */
function joinInside(root: string, from: string, given: string): string | null {
  const start = from === root ? "" : root === "" ? from : from.slice(root.length + 1);
  // An absolute root (a host that names files by their absolute paths) keeps its "/".
  const lead = root === "" && start.startsWith("/") ? "/" : "";
  const parts = start.split("/").filter((part) => part !== "");
  for (const part of given.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.pop() === undefined) return null;
    } else parts.push(part);
  }
  if (parts.length === 0) return null;
  const inside = parts.join("/");
  return root === "" ? `${lead}${inside}` : `${root}/${inside}`;
}

/** The first frame of `call` in a file of the user, as the host names it: its frame and its
 * names. */
function frameOf(
  host: AssetHost,
  call: Error,
): { frame: Frame; name: string; owner: { root: string; file: string } } | undefined {
  const own = new Set(OWN.map((mark) => host.frames(mark)[0]?.file));
  for (const frame of host.frames(call)) {
    if (own.has(frame.file)) continue;
    const name = host.name(frame.file);
    if (name === undefined) continue;
    const owner = host.owner === undefined ? { root: "", file: name } : host.owner(frame.file);
    if (owner === undefined) continue;
    return { frame, name, owner };
  }
  return undefined;
}

const locationOf = (name: string, frame: Frame): Location => ({ file: name, line: frame.line, col: frame.col });

const error = (
  code: string,
  message: string,
  location: Location | undefined,
  related: { label: string; location: Location }[],
  hint: string | undefined,
): Diagnostic => ({
  severity: "error",
  code,
  message,
  ...(location === undefined ? {} : { location }),
  stack: [],
  related,
  ...(hint === undefined ? {} : { hint }),
});

/** The file of `value` (an asset or a path) that `use` takes at the call `used`: the resolved
 * file, or the error at the line that gave the path. A string is `asset(value)` at the call
 * `used`. */
export function resolveAsset(
  place: AssetPlace,
  value: unknown,
  used: Error,
  use: AssetUse,
): ResolvedAsset | Diagnostic {
  const { host } = place;
  const fromUse = frameOf(host, used);
  const useAt = fromUse === undefined ? undefined : locationOf(fromUse.name, fromUse.frame);
  const fallback = place.fallback;
  const fallbackAt =
    fallback === undefined ? undefined : locationOf(host.name(fallback.file) ?? fallback.file, fallback);
  if (typeof value !== "string" && !isAsset(value)) {
    return error(
      "asset-path",
      `${use}: the file must be a path or an asset, not ${value === null ? "null" : typeof value}`,
      useAt ?? fallbackAt,
      [...place.related],
      `give a path from the folder of this file, like "./pictures/shot.png", or asset("./pictures/shot.png")`,
    );
  }
  const given = typeof value === "string" ? value : value.path;
  const call = typeof value === "string" ? used : value.call;
  const from = call === used ? fromUse : frameOf(host, call);
  const at = from === undefined ? fallbackAt : locationOf(from.name, from.frame);
  const related = [
    ...(at !== undefined && useAt !== undefined && (at.file !== useAt.file || at.line !== useAt.line)
      ? [{ label: "used at", location: useAt }]
      : []),
    ...place.related,
  ];
  const fail = (code: string, message: string, hint?: string): Diagnostic => error(code, message, at, related, hint);
  const quoted = JSON.stringify(given);
  if (typeof given !== "string") return fail("asset-path", `${use}: the path of the asset must be a string`);
  const problem = pathProblem(given);
  if (problem !== undefined) {
    return fail(
      "asset-path",
      `${use}: ${quoted} ${problem}`,
      'a path starts at the folder of the file that has the call: "./pictures/shot.png"',
    );
  }
  let file: string;
  let root: string;
  if (from === undefined) {
    if (fallback === undefined) return fail("asset-path", `${use}: ${quoted} has no file that gives it`);
    file = host.name(fallback.file) ?? fallback.file;
    root = place.project ?? "";
  } else {
    file = from.owner.file;
    root = from.owner.root;
    const project = place.project;
    // A file of the project: its owner root is the project folder, unless it is in a package of
    // its own inside the project.
    if (project !== undefined && inFolder(file, project) && !(root !== project && inFolder(root, project))) {
      root = project;
    }
  }
  const found = joinInside(root, dirname(file), given);
  const rootName = root === "" ? "the root folder" : root;
  if (found === null) {
    return fail(
      "asset-outside",
      `${use}: ${quoted} leaves its owner root, ${rootName}`,
      `a path starts at the folder of ${file}, and stays inside ${rootName}: move the file inside it, or make the asset in a file that owns it`,
    );
  }
  const spec = USES[use];
  const inside = root === "" ? found : found.slice(root.length + 1);
  if (inside.split("/").some((part) => part === "node_modules" || part.startsWith("."))) {
    return fail(
      "asset-path",
      `${use}: ${quoted} is in node_modules or in a hidden folder (${found}): the zip and the site do not carry it`,
      "put the file in a folder of its own package, and name it there with asset()",
    );
  }
  if (!isAssetFile(found)) {
    return fail(
      "asset-kind",
      `${use}: ${quoted} is not a file that aula loads (${found})`,
      `aula loads the files with these extensions: ${ASSET_EXTENSIONS.join(", ")}`,
    );
  }
  const source = host.media?.(found);
  if (source === undefined) {
    const old = place.legacy?.(use);
    const before = typeof value === "string" && old !== undefined ? joinInside(old.root, old.from, given) : null;
    const note =
      before !== null && before !== found && host.media?.(before) !== undefined
        ? ` Note: ${before} is a file. Before 0.18 this path started at ${use === "m.Image" ? "the chapter file" : "the project folder"}.`
        : "";
    return fail(
      "asset-missing",
      `${use}: no file ${quoted} (looked for ${found}: a path starts at the folder of the file that has the call)`,
      `add the file, or correct the path. If another file gives the path, make it there: asset(${JSON.stringify(given)}), and pass the asset.${note}`,
    );
  }
  if (!(spec.extensions as readonly string[]).includes(extension(found))) {
    return fail("asset-kind", `${use}: ${quoted} is not ${spec.what}`, `give ${use} ${spec.what}`);
  }
  return { path: found, given, size: source.size, read: () => source.read(), fail };
}

/** True when a value is a diagnostic, not a resolved file. */
export const isDiagnostic = (value: ResolvedAsset | Diagnostic): value is Diagnostic => "severity" in value;
