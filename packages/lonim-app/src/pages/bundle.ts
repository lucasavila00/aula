// Bundles TypeScript modules of a local checkout in the browser with esbuild (WebAssembly):
// from one entry module, it follows the relative imports through the `tree` (the files of the
// checkout), strips the types, and writes one ES module with its source map. `@beff/lonim`
// and the kit stay external: the import map (`imports`) gives each of them the URL of its
// module, so every bundle shares one engine and one kit.
//
// esbuild strips types a little more permissively than Node's type stripping (it accepts
// enums and parameter properties, for example). The CLI under Node, and CI, stay the
// authority on what a scene may contain.

import type { BuildOptions, BuildResult, Plugin } from "esbuild-wasm";

/** The files of the checkout, by paths from its root (`/`-separated, no leading `/`). */
export interface Tree {
  /** The text of `path`, or null when there is no such file. */
  read(path: string): Promise<string | null>;
}

/** The part of esbuild this module uses. */
export interface Esbuild {
  build(options: BuildOptions & { write: false }): Promise<BuildResult<BuildOptions & { write: false }>>;
}

/** A bundle: its code (with an inline source map) and its source map, whose source names are
 * `SOURCE_PREFIX` and a path from the checkout root. */
export interface Bundle {
  code: string;
  map: string;
}

/** Bare specifiers and the URLs of their modules. */
export type ImportMap = Readonly<Record<string, string>>;

export const SOURCE_PREFIX = "tree:";

/** The folder of a path from the root. */
export function dirname(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

/** `relative` resolved against the folder `from`; null when it leaves the root. */
export function join(from: string, relative: string): string | null {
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

const LOADERS = { ts: "ts", mts: "ts", js: "js", mjs: "js", json: "json" } as const;

function loaderOf(path: string): "ts" | "js" | "json" {
  const extension = path.slice(path.lastIndexOf(".") + 1);
  return extension in LOADERS ? LOADERS[extension as keyof typeof LOADERS] : "ts";
}

/** The plugin that reads modules from `tree` and keeps the `imports` external. */
export function treePlugin(tree: Tree, imports: ImportMap): Plugin {
  return {
    name: "lonim-tree",
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        const url = imports[args.path];
        if (url !== undefined) return { path: url, external: true };
        if (args.kind === "entry-point") return { path: args.path, namespace: "tree" };
        if (!args.path.startsWith("./") && !args.path.startsWith("../")) {
          return {
            errors: [
              {
                text: `cannot import "${args.path}": in the browser a module imports only relative files, @beff/lonim and the kit (${Object.keys(imports).join(", ")})`,
              },
            ],
          };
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
  } catch (error) {
    const errors = (error as { errors?: EsbuildMessage[] }).errors;
    if (Array.isArray(errors)) throw new BundleError(errors.map(message));
    throw error;
  }
  const code = result.outputFiles.find((f) => f.path.endsWith(".js"))?.text;
  const map = result.outputFiles.find((f) => f.path.endsWith(".js.map"))?.text;
  if (code === undefined || map === undefined) throw new Error("esbuild wrote no bundle");
  return { code, map };
}

/** The part of a package.json that finds its module. */
interface PackageManifest {
  name?: unknown;
  exports?: unknown;
  module?: unknown;
  main?: unknown;
}

function exportTarget(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if ("." in record) return exportTarget(record["."]);
  for (const key of ["browser", "import", "default"]) {
    if (key in record) return exportTarget(record[key]);
  }
  return null;
}

function manifest(text: string | null): PackageManifest | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as PackageManifest) : null;
  } catch {
    return null;
  }
}

/** The folders of the workspace packages: pnpm-workspace.yaml's `packages` or package.json's
 * `workspaces`, each a folder or `<folder>/*`. */
async function workspaceFolders(tree: Tree, list: (folder: string) => Promise<string[]>): Promise<string[]> {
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
  const workspaces = manifest(await tree.read("package.json")) as { workspaces?: unknown } | null;
  if (Array.isArray(workspaces?.workspaces)) {
    patterns.push(...workspaces.workspaces.filter((w): w is string => typeof w === "string"));
  }
  const folders: string[] = [];
  for (const pattern of patterns) {
    const clean = pattern.replace(/^\.\//, "").replace(/\/$/, "");
    if (clean.endsWith("/*")) {
      const parent = clean.slice(0, -2);
      folders.push(...(await list(parent)).map((name) => `${parent}/${name}`));
    } else if (!clean.includes("*")) folders.push(clean);
  }
  return folders;
}

/** The module file of the package `name` in the checkout: under `node_modules`, else among the
 * workspace packages. `list(folder)` names the subfolders of a folder. */
export async function resolvePackage(
  tree: Tree,
  list: (folder: string) => Promise<string[]>,
  name: string,
): Promise<string> {
  const candidates = [`node_modules/${name}`, ...(await workspaceFolders(tree, list))];
  for (const folder of candidates) {
    const found = manifest(await tree.read(`${folder}/package.json`));
    if (!found || (folder !== `node_modules/${name}` && found.name !== name)) continue;
    const target =
      exportTarget(found.exports) ??
      (typeof found.module === "string" ? found.module : null) ??
      (typeof found.main === "string" ? found.main : "index.ts");
    const path = join(folder, target);
    if (path !== null) return path;
  }
  throw new Error(`cannot find the package "${name}" in node_modules or the workspace packages`);
}
