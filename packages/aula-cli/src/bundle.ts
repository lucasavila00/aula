// Bundles TypeScript modules of a workspace with esbuild (WebAssembly): from one entry module, it
// follows the imports through the `tree` (the files of the workspace), strips the types, and
// writes one ES module with its source map and the list of the files it read. The web app runs
// it in the page on a folder or a zip; `aula bundle` runs it on the disk to find the files of a
// project zip. `@beff/aula`, `@beff/aula-method` and the kit stay external: the import map
// (`imports`) gives each of them the URL of its module, so every bundle shares one engine and
// one kit.
//
// esbuild strips types a little more permissively than Node's type stripping (it accepts
// enums and parameter properties, for example). The CLI under Node, and CI, stay the
// authority on what a chapter may contain.

import type { BuildOptions, BuildResult, Plugin } from "esbuild-wasm";

import type { Either } from "@beff/aula/errors";
import { type PackageJson, Parsers } from "./parsers.ts";

/** The files of a workspace, by paths from its root (`/`-separated, no leading `/`). */
export interface Tree {
  /** The text of `path`, or null when there is no such file. */
  read(path: string): Promise<string | null>;
  /** The names of the subfolders of `folder` ("" is the root). */
  list(folder: string): Promise<string[]>;
}

/** The part of esbuild this module uses. */
export interface Esbuild {
  build(options: BuildOptions & { write: false }): Promise<BuildResult<BuildOptions & { write: false }>>;
}

/** A bundle: its code (with an inline source map), its source map, whose source names are
 * `SOURCE_PREFIX` and a path from the workspace root, and the paths of the files it read. */
export interface Bundle {
  code: string;
  map: string;
  inputs: string[];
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
    name: "aula-tree",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        const url = imports[args.path];
        if (url !== undefined) return { path: url, external: true };
        // esbuild names some entry points with a leading "./".
        if (args.kind === "entry-point") return { path: join("", args.path) ?? args.path, namespace: "tree" };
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

/** Bundles the module `entry` (a path from the root) of `tree`; a Left has esbuild's messages (an
 * error of the workspace's code), one `file:line:col: text` a line. */
export async function bundle(
  esbuild: Esbuild,
  tree: Tree,
  entry: string,
  imports: ImportMap,
): Promise<Either<string, Bundle>> {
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
      metafile: true,
      logLevel: "silent",
      plugins: [treePlugin(tree, imports)],
    });
  } catch (error) {
    const errors: unknown = typeof error === "object" && error !== null ? Reflect.get(error, "errors") : undefined;
    if (Array.isArray(errors) && errors.every(isMessage)) return { _tag: "Left", left: errors.map(message).join("\n") };
    throw error;
  }
  const code = result.outputFiles.find((f) => f.path.endsWith(".js"))?.text;
  const map = result.outputFiles.find((f) => f.path.endsWith(".js.map"))?.text;
  if (code === undefined || map === undefined) throw new Error("esbuild wrote no bundle");
  const inputs = Object.keys(result.metafile?.inputs ?? {})
    .filter((input) => input.startsWith(SOURCE_PREFIX))
    .map((input) => input.slice(SOURCE_PREFIX.length));
  return { _tag: "Right", right: { code, map, inputs } };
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
 * manifest. Text that is not JSON throws JSON.parse's error. */
function manifest(file: string, text: string | null): PackageJson | null {
  if (text === null) return null;
  const parsed = Parsers.PackageJson.safeParse(JSON.parse(text));
  return parsed.success ? parsed.data : null;
}

/** The folders of the workspace packages: pnpm-workspace.yaml's `packages` or package.json's
 * `workspaces`, each a folder or `<folder>/*`. */
async function workspaceFolders(tree: Tree): Promise<string[]> {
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
export async function resolvePackage(tree: Tree, name: string): Promise<string> {
  const installed = await resolveBare(tree, name, "package.json");
  if (installed !== null) return installed;
  for (const folder of await workspaceFolders(tree)) {
    if (manifest(`${folder}/package.json`, await tree.read(`${folder}/package.json`))?.name !== name) continue;
    const found = await packageModule(tree, folder, ".");
    if (found !== null) return found;
  }
  throw new Error(`cannot find the package "${name}" in node_modules or the workspace packages`);
}
