// Bundles TypeScript modules of a local workspace in the browser with esbuild (WebAssembly):
// from one entry module, it follows the relative imports through the `tree` (the files of the
// workspace), strips the types, and writes one ES module with its source map. `@beff/lonim`
// and the kit stay external: the import map (`imports`) gives each of them the URL of its
// module, so every bundle shares one engine and one kit.
//
// esbuild strips types a little more permissively than Node's type stripping (it accepts
// enums and parameter properties, for example). The CLI under Node, and CI, stay the
// authority on what a chapter may contain.

import type { BuildOptions, BuildResult, Plugin } from "esbuild-wasm";

import { parseJson } from "@beff/lonim/errors";
import type { FilesLike } from "../capabilities.ts";
import type { PackageJson } from "@beff/lonim-cli/src/parsers.ts";
import { Parsers } from "../parsers.ts";

/** The files of the workspace (the `files` capability's reading part). */
export type Tree = Pick<FilesLike, "read">;

/** The part of esbuild this module uses. */
export interface Esbuild {
  build(options: BuildOptions & { write: false }): Promise<BuildResult<BuildOptions & { write: false }>>;
}

/** A bundle: its code (with an inline source map) and its source map, whose source names are
 * `SOURCE_PREFIX` and a path from the workspace root. */
export interface Bundle {
  code: string;
  map: string;
}

/** Bare specifiers and the URLs of their modules. */
export type ImportMap = Readonly<Record<string, string>>;

export const SOURCE_PREFIX = "tree:";

/** The folder of a path from the root. */
function dirname(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

/** `relative` resolved against the folder `from`; null when it leaves the root. */
function join(from: string, relative: string): string | null {
  const parts = from === "" ? [] : from.split("/");
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

const LOADERS = new Map<string, "ts" | "js" | "json">([
  ["ts", "ts"],
  ["mts", "ts"],
  ["js", "js"],
  ["mjs", "js"],
  ["json", "json"],
]);

const loaderOf = (path: string): "ts" | "js" | "json" => LOADERS.get(path.slice(path.lastIndexOf(".") + 1)) ?? "ts";

/** The plugin that reads modules from `tree` and keeps the `imports` external. */
function treePlugin(tree: Tree, imports: ImportMap): Plugin {
  return {
    name: "lonim-tree",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        const url = imports[args.path];
        if (url !== undefined) return { path: url, external: true };
        if (args.kind === "entry-point") return { path: args.path, namespace: "tree" };
        if (!args.path.startsWith("./") && !args.path.startsWith("../")) {
          const found = await resolveBare(tree, args.path, args.importer);
          if (found !== null) return { path: found, namespace: "tree" };
          return { errors: [{ text: `cannot find the package "${args.path}" in node_modules` }] };
        }
        const path = join(dirname(args.importer), args.path);
        if (path === null) return { errors: [{ text: `"${args.path}" is outside the folder you opened` }] };
        for (const candidate of [path, `${path}.ts`, `${path}/index.ts`]) {
          if ((await tree.read(candidate)) !== null) return { path: candidate, namespace: "tree" };
        }
        return { errors: [{ text: `cannot find "${args.path}" (${path})` }] };
      });
      build.onLoad({ filter: /.*/, namespace: "tree" }, async (args) => {
        const contents = await tree.read(args.path);
        if (contents === null) return { errors: [{ text: `cannot read ${args.path}` }] };
        return { contents, loader: loaderOf(args.path) };
      });
    },
  };
}

/** An esbuild failure, with its messages in `file:line:col: text` form. */
export class BundleError extends Error {
  constructor(messages: readonly string[]) {
    super(messages.join("\n"));
    this.name = "BundleError";
  }
}

interface EsbuildMessage {
  text: string;
  location: { file: string; line: number; column: number } | null;
}

function isMessage(value: unknown): value is EsbuildMessage {
  return typeof value === "object" && value !== null && typeof Reflect.get(value, "text") === "string";
}

const message = (m: EsbuildMessage): string => {
  if (!m.location) return m.text;
  const file = m.location.file.startsWith(SOURCE_PREFIX)
    ? m.location.file.slice(SOURCE_PREFIX.length)
    : m.location.file;
  return `${file}:${String(m.location.line)}:${String(m.location.column + 1)}: ${m.text}`;
};

/** Bundles the module `entry` (a path from the root) of `tree`. */
export async function bundle(esbuild: Esbuild, tree: Tree, entry: string, imports: ImportMap): Promise<Bundle> {
  let result: BuildResult<BuildOptions & { write: false }>;
  try {
    result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2024",
      outfile: "bundle.js",
      sourcemap: "both",
      sourcesContent: false,
      logLevel: "silent",
      plugins: [treePlugin(tree, imports)],
    });
    // oxlint-disable-next-line lonim/no-catch -- esbuild throws its messages in an object; BundleError gives them as the error
  } catch (error) {
    const errors: unknown = typeof error === "object" && error !== null ? Reflect.get(error, "errors") : undefined;
    if (Array.isArray(errors) && errors.every(isMessage)) throw new BundleError(errors.map(message));
    throw error;
  }
  const code = result.outputFiles.find((f) => f.path.endsWith(".js"))?.text;
  const map = result.outputFiles.find((f) => f.path.endsWith(".js.map"))?.text;
  if (code === undefined || map === undefined) throw new Error("esbuild wrote no bundle");
  return { code, map };
}

/** The file of `subpath` (`.` or `./x`) in a package.json's `exports`. */
function exportTarget(exports: unknown, subpath: string): string | null {
  if (typeof exports === "string") return subpath === "." ? exports : null;
  if (typeof exports !== "object" || exports === null) return null;
  const keys = Object.keys(exports);
  if (keys.some((key) => key.startsWith("."))) {
    return subpath in exports ? exportTarget(Reflect.get(exports, subpath), ".") : null;
  }
  for (const key of ["browser", "import", "default"]) {
    if (key in exports) return exportTarget(Reflect.get(exports, key), ".");
  }
  return null;
}

/** A bare specifier's package name and subpath: `@a/b/c` is `@a/b` and `./c`. */
function packageOf(specifier: string): { name: string; subpath: string } {
  const parts = specifier.split("/");
  const size = specifier.startsWith("@") ? 2 : 1;
  const rest = parts.slice(size).join("/");
  return { name: parts.slice(0, size).join("/"), subpath: rest === "" ? "." : `./${rest}` };
}

/** The module file of a package folder's `subpath`, or null without a package.json there. */
async function packageModule(tree: Tree, folder: string, subpath: string): Promise<string | null> {
  const found = manifest(`${folder}/package.json`, await tree.read(`${folder}/package.json`));
  if (!found) return null;
  const target =
    exportTarget(found.exports, subpath) ?? (subpath === "." ? (found.module ?? found.main ?? "index.js") : subpath);
  return join(folder, target);
}

/** The module of the bare `specifier` imported by `importer`: in the `node_modules` folders
 * from the importer's folder up to the root, as Node finds it. */
async function resolveBare(tree: Tree, specifier: string, importer: string): Promise<string | null> {
  const { name, subpath } = packageOf(specifier);
  for (let dir = dirname(importer); ; dir = dirname(dir)) {
    const found = await packageModule(
      tree,
      dir === "" ? `node_modules/${name}` : `${dir}/node_modules/${name}`,
      subpath,
    );
    if (found !== null) return found;
    if (dir === "") return null;
  }
}

/** The package.json `file` of text `text`: null when there is none, or when it is not a package
 * manifest. Text that is not JSON throws a LonimError that names the file. */
function manifest(file: string, text: string | null): PackageJson | null {
  if (text === null) return null;
  const data = parseJson(text, file, "correct the JSON of this file");
  if (data._tag === "Left") throw data.left;
  const parsed = Parsers.PackageJson.safeParse(data.right);
  return parsed.success ? parsed.data : null;
}

/** The folders of the workspace packages: pnpm-workspace.yaml's `packages` or package.json's
 * `workspaces`, each a folder or `<folder>/*`. */
async function workspaceFolders(tree: Tree & Pick<FilesLike, "list">): Promise<string[]> {
  const patterns: string[] = [];
  const pnpm = await tree.read("pnpm-workspace.yaml");
  if (pnpm !== null) {
    let inside = false;
    for (const line of pnpm.split("\n")) {
      if (/^packages:\s*$/.test(line)) inside = true;
      else if (/^\S/.test(line)) inside = false;
      else if (inside) {
        const item = /^\s*-\s*["']?([^"'#]+?)["']?\s*(#.*)?$/.exec(line)?.[1];
        if (item !== undefined) patterns.push(item);
      }
    }
  }
  patterns.push(...(manifest("package.json", await tree.read("package.json"))?.workspaces ?? []));
  const folders: string[] = [];
  for (const pattern of patterns) {
    const clean = pattern.replace(/^\.\//, "").replace(/\/$/, "");
    if (clean.endsWith("/*")) {
      const parent = clean.slice(0, -2);
      folders.push(...(await tree.list(parent)).map((name) => `${parent}/${name}`));
    } else if (!clean.includes("*")) folders.push(clean);
  }
  return folders;
}

/** The module file of the package `name` in the workspace: under `node_modules`, else among
 * the workspace packages. */
export async function resolvePackage(tree: Tree & Pick<FilesLike, "list">, name: string): Promise<string> {
  const installed = await resolveBare(tree, name, "package.json");
  if (installed !== null) return installed;
  for (const folder of await workspaceFolders(tree)) {
    if (manifest(`${folder}/package.json`, await tree.read(`${folder}/package.json`))?.name !== name) continue;
    const found = await packageModule(tree, folder, ".");
    if (found !== null) return found;
  }
  throw new Error(`cannot find the package "${name}" in node_modules or the workspace packages`);
}
