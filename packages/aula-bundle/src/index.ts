// `@beff/aula-bundle`: bundles TypeScript modules with esbuild (WebAssembly): from one entry module, it follows the
// imports through the `tree` (the files of the folder that the page opened), strips the
// types, and writes one ES module with its source map and the list of the files it read. The web
// app runs it in the page on a folder or a zip; `aula bundle` runs it on the disk to find the
// files of a project zip. `@beff/aula` and `@beff/aula-method` stay external: the import map
// (`imports`) gives each of them the URL of its module, so every bundle shares one engine. A kit
// is a package like any other: the bundle has it.
//
// `projectModules` finds the projects of a tree, in the order of the playlist: its `index.ts`,
// or the `index.ts` of each subfolder and of each section (a subfolder of project folders). The
// order prefix of a folder name (`01-`) sets the order, and it is not part of the name. An
// `index.ts` counts as a project only when it has a default export — the contract of
// `export default defineProject(...)`. A kit with only named exports is not a project.
//
// esbuild strips types a little more permissively than Node's type stripping (it accepts
// enums and parameter properties, for example). The CLI under Node, and CI, stay the
// authority on what a chapter may contain.

import type { BuildOptions, BuildResult, Plugin } from "esbuild-wasm";

import type { Either } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";
import { type PackageJson, Parsers } from "./parsers.ts";

export type { PackageJson } from "./parsers.ts";
export { Parsers } from "./parsers.ts";

/** The files of a folder, by paths from it (`/`-separated, no leading `/`). */
export interface Tree {
  /** The text of `path`, or null when there is no such file. */
  read(path: string): Promise<string | null>;
  /** The names of the subfolders of `folder` ("" is the root). */
  list(folder: string): Promise<string[]>;
}

/** A tree of the files `paths` (from the root): `read` gives the text of a file (null when there
 * is no such file), and `list` finds the subfolders from the paths. It serves a zip and a site,
 * where the host cannot list a folder. */
export function pathsTree(paths: Iterable<string>, read: Tree["read"]): Tree {
  const all = [...paths];
  return {
    read,
    list: (folder) => {
      const prefix = folder === "" ? "" : `${folder}/`;
      const names = new Set<string>();
      for (const path of all) {
        if (!path.startsWith(prefix)) continue;
        const [first, ...rest] = path.slice(prefix.length).split("/");
        if (first !== undefined && rest.length > 0) names.add(first);
      }
      return Promise.resolve([...names].toSorted());
    },
  };
}

/** Host-provided bundler capability (esbuild in Node, or lazy-loaded esbuild-wasm in the browser). */
export interface Bundler {
  build(options: BuildOptions & { write: false }): Promise<BuildResult<BuildOptions & { write: false }>>;
}

/** A bundle: its code (with an inline source map), its source map, whose source names are
 * `SOURCE_PREFIX` and a path from the root, and the paths of the files it read. */
export interface Bundle {
  code: string;
  map: string;
  inputs: string[];
}

/** Bare specifiers and the URLs of their modules. */
export type ImportMap = Readonly<Record<string, string>>;

/** The packages that the player provides: external in every bundle. */
export const PROVIDED: readonly string[] = ["@beff/aula", "@beff/aula-method"];

/** Canonical external specifiers written into a `WorkspaceBundle` for the player-provided packages.
 * `linkBundle` rewrites them to the host's concrete module URLs at load time. */
export const PROVIDED_IMPORTS: ImportMap = Object.fromEntries(PROVIDED.map((name) => [name, `aula-provide:${name}`]));

/** The synthetic entry module that imports every project in a workspace and exports them in
 * playlist order. */
export const LIST_MODULE = "aula-projects.ts";

/** Rewrites the canonical placeholder specifiers in a prebuilt bundle to `player`'s concrete
 * module URLs (e.g. `assets/<id>/aula.js` in the browser, or `@beff/aula` in Node). Neither string
 * contains newlines, so line numbers in the source map stay aligned. */
export function linkBundle(code: string, player: ImportMap): string {
  let out = code;
  for (const [pkg, placeholder] of Object.entries(PROVIDED_IMPORTS)) {
    const target = player[pkg];
    if (target !== undefined) out = out.replaceAll(JSON.stringify(placeholder), JSON.stringify(target));
  }
  return out;
}

/** The single canonical prebuilt bundle of a workspace, consumed identically by the browser from
 * `aula web`, `aula site`, and lazy-bundled project `.zip` files. */
export interface WorkspaceBundle {
  /** The workspace folder or zip name. */
  name: string;
  /** The projects of the workspace, in playlist order. */
  projects: ProjectModule[];
  /** Bundled ESM module for `LIST_MODULE`, with canonical `PROVIDED_IMPORTS` externals. */
  code: string;
  /** Source map JSON whose source names start with `SOURCE_PREFIX`. */
  map: string;
}

/** The output of `bundleWorkspace`: the canonical `WorkspaceBundle` and the workspace-relative
 * input file paths esbuild read (used by `aula web` to watch edited files and kits). */
export interface BundledWorkspace {
  bundle: WorkspaceBundle;
  inputs: string[];
}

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
          const found = await resolvePackage(tree, args.path, args.importer);
          if (found !== null) return { path: found, namespace: "tree" };
          return {
            errors: [{ text: `cannot find the package "${args.path}" in node_modules or the workspace packages` }],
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

interface EsbuildMessage {
  text: string;
  location: { file: string; line: number; column: number } | null;
}

function isMessage(value: unknown): value is EsbuildMessage {
  return typeof value === "object" && value !== null && typeof Reflect.get(value, "text") === "string";
}

/** The diagnostic of an esbuild message, at its place in the tree. */
const diagnostic = ({ text, location: at }: EsbuildMessage): Diagnostic => ({
  severity: "error",
  code: "bundle-error",
  message: text,
  ...(at ? { location: { file: at.file.replace(SOURCE_PREFIX, ""), line: at.line, col: at.column + 1 } } : {}),
  stack: [],
  related: [],
});

/** Bundles the module `entry` (a path from the root) of `tree`; a Left has esbuild's messages (an
 * error of the user's code) as diagnostics. */
export async function bundle(
  bundler: Bundler,
  tree: Tree,
  entry: string,
  imports: ImportMap,
): Promise<Either<Diagnostic[], Bundle>> {
  let result: BuildResult<BuildOptions & { write: false }>;
  try {
    result = await bundler.build({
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
    if (Array.isArray(errors) && errors.every(isMessage)) return { _tag: "Left", left: errors.map(diagnostic) };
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

/** The module of the bare `specifier` imported by `importer`: under `node_modules`, else among
 * the workspace packages (a folder that a browser opens has no links to them); null when no
 * package has that name. */
export async function resolvePackage(tree: Tree, specifier: string, importer: string): Promise<string | null> {
  const installed = await resolveBare(tree, specifier, importer);
  if (installed !== null) return installed;
  const { name, subpath } = packageOf(specifier);
  for (const folder of await workspaceFolders(tree)) {
    if (manifest(`${folder}/package.json`, await tree.read(`${folder}/package.json`))?.name !== name) continue;
    return packageModule(tree, folder, subpath);
  }
  return null;
}

/** One project of a tree. */
export interface ProjectModule {
  /** The path of its `index.ts` from the root. */
  module: string;
  /** Its name: the name of its folder without the order prefix (`projectName`). */
  name: string;
  /** The heading of its section (`sectionHeading`), when it is in one. */
  section?: string;
}

/** The order prefix of a folder name: digits and a hyphen (`01-`, `20-`). */
const ORDER = /^(\d+)-/;

/** The name of a project from the name of its folder: without the order prefix
 * (`01-from-request-to-video` is `from-request-to-video`). */
export const projectName = (folder: string): string => folder.replace(ORDER, "");

/** The heading of a section from the name of its folder: without the order prefix, with a space
 * for each hyphen and a capital first letter (`02-basics` is "Basics"). */
function sectionHeading(folder: string): string {
  const words = projectName(folder).replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** -1, 0 or 1, as `a` sorts before, with or after `b`. */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The order of two folder names: by the number of the order prefix, then by the name without
 * it. A name with no prefix comes after every name with a prefix. The full names break a tie. */
function folderOrder(a: string, b: string): number {
  const x = ORDER.exec(a)?.[1];
  const y = ORDER.exec(b)?.[1];
  if (x === undefined || y === undefined) {
    if (x !== y) return x === undefined ? 1 : -1;
  } else {
    // Numbers of any length: without the leading zeros, a longer number is larger.
    const [m, n] = [x.replace(/^0+/, ""), y.replace(/^0+/, "")];
    const by = m.length - n.length || compare(m, n);
    if (by !== 0) return by;
  }
  return compare(projectName(a), projectName(b)) || compare(a, b);
}

/** The subfolders of `folder` that can hold projects, in order: no `node_modules`, and no folder
 * whose name starts with `.`. */
async function subfolders(tree: Tree, folder: string): Promise<string[]> {
  const names = await tree.list(folder);
  return names.filter((name) => name !== "node_modules" && !name.startsWith(".")).toSorted(folderOrder);
}

const exists = async (tree: Tree, path: string): Promise<boolean> => (await tree.read(path)) !== null;

/** Whether TypeScript/JavaScript `source` has a default export (`export default …` or
 * `export { … as default }`). That is the project-module contract: `export default defineProject(...)`.
 * Named-only modules (kits: `export { theme }`, `export * as kit`) are not projects. */
export function hasDefaultExport(source: string): boolean {
  return /\bexport\s+default\b/.test(source) || /\bexport\s*\{[^}]*\bas\s+default\b/.test(source);
}

/** Whether `module` (a path from the root) is an aula project module: it exists and has a default
 * export. Used by playlist discovery so kits and other named-export packages are not listed. */
async function isProjectModule(tree: Tree, module: string): Promise<boolean> {
  const source = await tree.read(module);
  return source !== null && hasDefaultExport(source);
}

/** The projects of `tree`, whose root folder is named `root`, in the order of the playlist.
 * When the root has `index.ts` (a project folder, or a project zip), it is the one project: the
 * folder was opened on purpose, and a missing default export is diagnosed at bundle time.
 * Else each subfolder whose `index.ts` has a default export is a project, and a subfolder
 * without a project `index.ts`, whose own subfolders have one, is a section: its projects come
 * together, at its place. The search goes no deeper. An `index.ts` with only named exports is
 * not a project. A Left names two projects with the same name. */
export async function projectModules(tree: Tree, root: string): Promise<Either<Diagnostic[], ProjectModule[]>> {
  if (await exists(tree, "index.ts"))
    return { _tag: "Right", right: [{ module: "index.ts", name: projectName(root) }] };
  const found: ProjectModule[] = [];
  for (const folder of await subfolders(tree, "")) {
    const module = `${folder}/index.ts`;
    if (await exists(tree, module)) {
      if (await isProjectModule(tree, module)) found.push({ module, name: projectName(folder) });
      continue;
    }
    for (const inner of await subfolders(tree, folder)) {
      const nested = `${folder}/${inner}/index.ts`;
      if (!(await isProjectModule(tree, nested))) continue;
      found.push({ module: nested, name: projectName(inner), section: sectionHeading(folder) });
    }
  }
  const errors: Diagnostic[] = [];
  found.forEach((project, i) => {
    const first = found.findIndex((other) => other.name === project.name);
    if (first === i) return;
    const folders = [found[first], project].map((p) => (p?.module ?? "").slice(0, -"/index.ts".length));
    errors.push({
      severity: "error",
      code: "duplicate-project-name",
      message: `two projects have the name ${project.name}: ${folders.join(" and ")}`,
      hint: "the name of a project is its folder name without the order prefix: rename one of the folders",
      stack: [],
      related: [],
    });
  });
  return errors.length > 0 ? { _tag: "Left", left: errors } : { _tag: "Right", right: found };
}

/** Diagnostic when the opened root (or a listed module) has no default export. */
function notAProject(module: string): Diagnostic {
  return {
    severity: "error",
    code: "not-a-project",
    message: `${module} is not an aula project (expected \`export default defineProject(...)\`)`,
    hint: "a project module default-exports defineProject; a kit with only named exports is not a project — open the playlist folder of project folders, or a single project folder",
    location: { file: module, line: 1, col: 1 },
    stack: [],
    related: [],
  };
}

/** Bundles every project of `tree` (rooted at `root`) into one canonical `WorkspaceBundle` using
 * the host-provided `bundler`. Used by `aula site`, `aula web`, and (for `.zip` files) the browser.
 * Throws when the tree has no project. */
export async function bundleWorkspace(
  bundler: Bundler,
  tree: Tree,
  root: string,
): Promise<Either<Diagnostic[], BundledWorkspace>> {
  const listed = await projectModules(tree, root);
  if (listed._tag === "Left") return listed;
  const projects = listed.right;
  if (projects.length === 0) {
    throw new Error(
      "no project here: open a project folder whose index.ts default-exports defineProject, or a playlist of such folders",
    );
  }
  // Root was opened on purpose: diagnose a missing default export before synthesizing LIST_MODULE.
  if (projects.length === 1 && projects[0]?.module === "index.ts") {
    const source = await tree.read("index.ts");
    if (source !== null && !hasDefaultExport(source)) {
      return { _tag: "Left", left: [notAProject("index.ts")] };
    }
  }
  const list = [
    ...projects.map((project, i) => `import p${String(i)} from ${JSON.stringify(`./${project.module}`)};`),
    `export default [${projects.map((_, i) => `p${String(i)}`).join(", ")}];`,
  ].join("\n");
  const virtual: Tree = {
    read: (path) => (path === LIST_MODULE ? Promise.resolve(list) : tree.read(path)),
    list: (folder) => tree.list(folder),
  };
  const bundled = await bundle(bundler, virtual, LIST_MODULE, PROVIDED_IMPORTS);
  if (bundled._tag === "Left") return bundled;
  return {
    _tag: "Right",
    right: {
      bundle: { name: root, projects, code: bundled.right.code, map: bundled.right.map },
      inputs: bundled.right.inputs,
    },
  };
}
