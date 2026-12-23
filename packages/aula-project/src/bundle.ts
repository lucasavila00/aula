// `aula-project`: bundles TypeScript modules with esbuild (WebAssembly): from one entry module, it follows the
// imports through the `tree` (the files of a folder), strips the types, and writes one ES module
// with its source map and the list of the files it read. The `aula` command runs it on the disk
// (`aula build`), and the web app runs the bundle. `@beff/aula` and `@beff/aula-method` stay external: the import map
// (`imports`) gives each of them the URL of its module, so every bundle shares one engine. A kit
// is a package like any other: the bundle has it.
//
// The bundle of a repository has the entry module that its `aula.json` names, and the modules that
// it imports: a video (`AulaVideo`) or a series (`AulaSeries`). No folder is scanned.

import type { Capabilities } from "@beff/diy";
import type { BuildOptions, BuildResult, Metafile, Plugin } from "esbuild-wasm";

import {
  assetModule,
  type BundleGraph,
  type ImportProblem,
  isAssetFile,
  isModuleFile,
  type Location,
  missingFile,
  unknownFile,
  type Either,
  type Diagnostic,
  error,
  fault,
  parseJson,
  PROVIDE,
  type RunStorageCapability,
} from "aula-engine";
import { printErrors } from "@beff/client";

import type { SiteCode } from "aula-engine/site";

import { type PackageExports, type PackageJson, Parsers } from "./parsers.ts";
import { BROWSER_TARGETS } from "./browsers.ts";
import { type EsbuildCapability, getBundlerMemoized } from "./bundler.ts";

/** The files of a folder, by paths from it (`/`-separated, no leading `/`). */
export interface Tree {
  /** The text of `path`, or null when there is no such file. */
  read(path: string): Promise<string | null | undefined>;
  /** The names of the subfolders of `folder` ("" is the root). */
  list(folder: string): Promise<string[]>;
  /** The path from the root of the real folder of `folder`, after links (a `file:` or workspace
   * package in `node_modules` is a link): null when the real folder is outside the root or in a
   * `node_modules` folder, or when there is no such folder. A tree with no links leaves it out. */
  real?: ((folder: string) => Promise<string | null | undefined>) | null | undefined;
}

/** One output file of a bundle: its path from the folder of the bundle, its code (its
 * `sourceMappingURL` names its map, `<path>.map`) and its source map, whose source names are
 * `SOURCE_PREFIX` and a path from the root. */
export interface BundleOutput {
  path: string;
  code: string;
  map: string;
}

/** A bundle, split at each `import()` (ADR 16): its entry file, one entry file for each
 * `import()`, and the chunks of the code that they share; the metafile of esbuild; and the paths
 * of the files it read. */
export interface Bundle {
  /** The path of the entry file in `files`. */
  entry: string;
  files: BundleOutput[];
  /** The errors of the modules that do not build: each of them is a module that throws its error, and loads only
   * with a lazy part. */
  broken: readonly Diagnostic[];
  /** The metafile of esbuild: `loadedInputs`, `lazyOutputs` and `bundleGraph` read it. */
  metafile: Metafile;
  inputs: string[];
  /** The `import` statements of each module of the tree: the module that each imports and the
   * place of its specifier in the importing module, from the root of the tree. */
  imports: readonly {
    module: string;
    imports: readonly { module: string; place: Location }[];
  }[];
}

/** The module of a package that the player provides, in the list of the player's build
 * (`aula-npm/assets/provided-<hash>.json`): its file beside the list, and the names that it exports. */
interface PlayerModule {
  file: string;
  exports: string[];
}

/** Bare specifiers and the URLs of their modules. */
export type ImportMap = Readonly<Record<string, string>>;

/** The packages that the player provides: external in every bundle. */
const PROVIDED: readonly string[] = ["@beff/aula", "@beff/aula-method"];

/** The names by which a `RepositoryBundle` imports the packages that the player provides. Each host
 * links them to its own module URLs when it writes the files (`linkBundle` of `Site`). */
export const PROVIDED_IMPORTS: ImportMap = Object.fromEntries(PROVIDED.map((name) => [name, `${PROVIDE}${name}`]));

/** The canonical prebuilt bundle of a repository, consumed identically by `aula build` and the other
 * commands: its files, with the canonical `PROVIDED_IMPORTS` externals, which each host links to
 * its own URLs (`linkBundle` of `Site`) when it writes them. */
export interface RepositoryBundle extends Omit<Bundle, "inputs" | "broken"> {
  /** The repository folder or zip name. */
  name: string;
}

/** The output of `bundleRepository`: the canonical `RepositoryBundle` and the paths, from the
 * root of the tree, of the input files that esbuild read: the modules and the imported files of the scenes
 * (the site carries the files). */
export interface BundledRepository {
  bundle: RepositoryBundle;
  inputs: string[];
  /** The errors of the modules of lazy parts that do not build. */
  broken: readonly Diagnostic[];
}

export const SOURCE_PREFIX = "tree:";

/** The folder of a path from the root. */
function dirname(path: string): string {
  const at = path.lastIndexOf("/");
  return at < 0 ? "" : path.slice(0, at);
}

/** `relative` resolved against the folder `from`; null when it leaves the root. */
function join(from: string, relative: string): string | null | undefined {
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

/** The place of the `import` statement of `specifier` in `source`: the first line and column
 * that has `specifier` in quotes and that `used` has not taken (line and column from 1). */
function placeOfImport(
  source: string,
  specifier: string,
  used: Set<string>,
): { line: number; col: number } | null | undefined {
  if (specifier === "") return null;
  for (const [index, line] of source.split("\n").entries()) {
    for (const quote of ['"', "'"]) {
      const needle = `${quote}${specifier}${quote}`;
      for (let from = 0; ;) {
        const at = line.indexOf(needle, from);
        if (at < 0) break;
        const col = at + 1;
        const key = `${index + 1}:${col}`;
        if (!used.has(key)) {
          used.add(key);
          return { line: index + 1, col };
        }
        from = at + 1;
      }
    }
  }
  return null;
}

/** The `import` statements of each module of the tree, with the place of each statement. */
function importStatements(metafile: Metafile, sources: ReadonlyMap<string, string>): Bundle["imports"] {
  return Object.entries(metafile.inputs).flatMap(([input, { imports }]) => {
    const module = treePath(input);
    if (module == null) return [];
    const source = sources.get(module);
    const used = new Set<string>();
    const statements = imports.flatMap((one) => {
      if (one.kind !== "import-statement") return [];
      const target = treePath(one.path);
      if (target == null) return [];
      const original = one.original;
      const place = source == null || original == null ? null : placeOfImport(source, original, used);
      return [
        {
          module: target,
          place: { file: module, line: place?.line ?? 1, col: place?.col ?? 1 },
        },
      ];
    });
    return [{ module, imports: statements }];
  });
}

/** The loader of each extension of `MODULE_EXTENSIONS`. */
const LOADERS = new Map<string, "ts" | "js" | "json">([
  ["ts", "ts"],
  ["mts", "ts"],
  ["cts", "ts"],
  ["js", "js"],
  ["mjs", "js"],
  ["cjs", "js"],
  ["json", "json"],
]);

const loaderOf = (path: string): "ts" | "js" | "json" => LOADERS.get(path.slice(path.lastIndexOf(".") + 1)) ?? "ts";

/** The name of the plugin that reads the tree: its errors have a code (`detail`) and a fix
 * (`notes`). */
const PLUGIN = "aula-tree";

/** The error of an import, as esbuild takes it from the plugin: at the line of the import. */
const failed = ({ code, message, hint }: ImportProblem) => ({
  errors: [{ detail: code, text: message, notes: [{ text: hint }] }],
});

/** The tree path `path` that `specifier` names: an error when it is neither a module nor a file
 * that a scene loads. */
const resolved = (specifier: string, path: string) =>
  isAssetFile(path) || isModuleFile(path) ? { path, namespace: "tree" } : failed(unknownFile(specifier));

/** The plugin that reads modules from `tree` and keeps the `imports` external. An import of a file
 * that a scene loads (`import logo from "./logo.svg"`) is its asset module (`assetModule`, the rule
 * of every module loader of aula), named by its path from the root of the tree. A module of
 * `broken` is a module that throws its diagnostic (`throwing`). */
function treePlugin(
  tree: Tree,
  imports: ImportMap,
  broken: ReadonlyMap<string, Diagnostic>,
  sources: Map<string, string>,
): Plugin {
  return {
    name: PLUGIN,
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        const url = imports[args.path];
        if (url != null) return { path: url, external: true };
        // esbuild names some entry points with a leading "./".
        if (args.kind === "entry-point") return { path: join("", args.path) ?? args.path, namespace: "tree" };
        if (!args.path.startsWith("./") && !args.path.startsWith("../")) {
          const file = await resolvePackage(tree, args.path, args.importer);
          if (file != null) return resolved(args.path, file);
          return {
            errors: [{ text: `cannot find the package "${args.path}" in node_modules or the workspace packages` }],
          };
        }
        const path = join(dirname(args.importer), args.path);
        if (path == null) return { errors: [{ text: `"${args.path}" is outside the folder you opened` }] };
        for (const candidate of [path, `${path}.ts`]) {
          if ((await tree.read(candidate)) != null) return resolved(args.path, candidate);
        }
        return failed(missingFile(args.path, path));
      });
      build.onLoad({ filter: /.*/, namespace: "tree" }, async (args) => {
        if (isAssetFile(args.path)) return { contents: assetModule(args.path), loader: "js" };
        const failure = broken.get(args.path);
        if (failure != null) return { contents: throwing(failure), loader: "js" };
        const contents = await tree.read(args.path);
        if (contents == null) return { errors: [{ text: `cannot read ${args.path}` }] };
        sources.set(args.path, contents);
        return { contents, loader: loaderOf(args.path) };
      });
    },
  };
}

interface EsbuildMessage {
  detail: unknown;
  pluginName?: string | null | undefined;
  text: string;
  location: { file: string; line: number; column: number } | null | undefined;
  notes?: readonly { text: string }[] | null | undefined;
}

function isMessage(value: unknown): value is EsbuildMessage {
  return typeof value === "object" && value != null && typeof Reflect.get(value, "text") === "string";
}

/** The diagnostic of an esbuild message, at its place in the tree. An error of the plugin has its
 * code and its fix. */
const diagnostic = ({ detail, pluginName, text, location: at, notes }: EsbuildMessage): Diagnostic => {
  const code = pluginName === PLUGIN && typeof detail === "string" ? detail : undefined;
  const hint = code == null ? undefined : notes?.[0]?.text;
  return {
    severity: "error",
    code: code ?? "bundle-error",
    message: text,
    ...(at ? { location: { file: at.file.replace(SOURCE_PREFIX, ""), line: at.line, col: at.column + 1 } } : {}),
    stack: [],
    related: [],
    ...(hint == null ? {} : { hint }),
  };
};

/** The folder of the output files of the bundler: absolute, so that each output has one name. */
const OUT = "/out";

/** The path from `OUT` of an output file that esbuild names (`/out/<path>`). */
const own = (path: string): string => path.slice(path.indexOf(`${OUT.slice(1)}/`) + OUT.length);

/** The path from the root of an input that the metafile names (`tree:<path>`), or null for an
 * input that is not in the tree. */
const treePath = (input: string): string | null | undefined =>
  input.startsWith(SOURCE_PREFIX) ? input.slice(SOURCE_PREFIX.length) : null;

/** A module that throws `failure` when it loads: an error that carries the diagnostic, which
 * `diagnosticOf` of aula-engine reports at its place. */
const throwing = (failure: Diagnostic): string =>
  `throw Object.assign(new Error(${JSON.stringify(failure.message)}), { diagnostic: ${JSON.stringify(failure)} });\n`;

/** The first error of each module of `errors`, by its path from the root; null when an error has
 * no module. */
function brokenModules(errors: readonly Diagnostic[]): Map<string, Diagnostic> | null | undefined {
  const broken = new Map<string, Diagnostic>();
  for (const one of errors) {
    if (one.location == null) return null;
    if (!broken.has(one.location.file)) broken.set(one.location.file, one);
  }
  return broken;
}

type Built = BuildResult<BuildOptions & { write: false }>;

/** Builds the module `entry` of `tree`, split at each `import()`, with each module of `broken` a
 * module that throws its diagnostic; a Left has esbuild's messages as diagnostics. */
async function esbuildOnce(
  capabilities: Capabilities<EsbuildCapability | RunStorageCapability>,
  tree: Tree,
  entry: string,
  imports: ImportMap,
  broken: ReadonlyMap<string, Diagnostic>,
  sources: Map<string, string>,
): Promise<Either<Diagnostic[], Built>> {
  try {
    const result = await getBundlerMemoized(capabilities).build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: [...BROWSER_TARGETS],
      splitting: true,
      absWorkingDir: "/",
      outdir: OUT,
      entryNames: "[dir]/[name]-[hash]",
      chunkNames: "chunk-[hash]",
      sourcemap: "linked",
      sourcesContent: false,
      metafile: true,
      logLevel: "silent",
      plugins: [treePlugin(tree, imports, broken, sources)],
    });
    return { _tag: "Right", right: result };
  } catch (failure) {
    const errors: unknown = typeof failure === "object" && failure != null ? Reflect.get(failure, "errors") : undefined;
    if (Array.isArray(errors) && errors.every(isMessage)) return { _tag: "Left", left: errors.map(diagnostic) };
    throw failure;
  }
}

/** Bundles the module `entry` (a path from the root) of `tree`, split at each `import()`; a Left
 * has esbuild's messages (an error of the user's code) as diagnostics. When a module does not
 * build, it bundles again one time with that module a module that throws its error: a lazy part
 * (ADR 16) with an error is then an error of that part only. An error in a module that loads with
 * the entry, or with no module, stays a Left. */
export async function bundle(
  capabilities: Capabilities<EsbuildCapability | RunStorageCapability>,
  tree: Tree,
  entry: string,
  imports: ImportMap,
): Promise<Either<Diagnostic[], Bundle>> {
  const firstSources = new Map<string, string>();
  const first = await esbuildOnce(capabilities, tree, entry, imports, new Map(), firstSources);
  if (first._tag === "Right")
    return { _tag: "Right", right: { ...written(first.right, entry, firstSources), broken: [] } };
  const broken = brokenModules(first.left);
  if (broken == null) return first;
  const againSources = new Map<string, string>();
  const again = await esbuildOnce(capabilities, tree, entry, imports, broken, againSources);
  if (again._tag === "Left") return again;
  const done = written(again.right, entry, againSources);
  const withEntry = loadedInputs(done.metafile, done.entry);
  const stops = first.left.filter((one) => one.location != null && withEntry.has(one.location.file));
  return stops.length > 0 ? { _tag: "Left", left: stops } : { _tag: "Right", right: { ...done, broken: first.left } };
}

/** The bundle of the module `entry` that esbuild built as `result`. */
function written(result: Built, entry: string, sources: ReadonlyMap<string, string>): Omit<Bundle, "broken"> {
  const maps = new Map(
    result.outputFiles.filter((f) => f.path.endsWith(".js.map")).map((f) => [own(f.path).slice(0, -4), f.text]),
  );
  const files = result.outputFiles
    .filter((f) => f.path.endsWith(".js"))
    .map((f) => ({
      path: own(f.path),
      code: f.text,
      map: maps.get(own(f.path)) ?? fault(`esbuild wrote no map of ${f.path}`),
    }));
  const metafile = result.metafile ?? fault("esbuild wrote no metafile");
  const main = Object.entries(metafile.outputs).find(
    ([path, output]) => path.endsWith(".js") && output.entryPoint != null && treePath(output.entryPoint) === entry,
  )?.[0];
  if (main == null || files.length === 0) throw new Error("esbuild wrote no bundle");
  const inputs = Object.keys(metafile.inputs).flatMap((input) => treePath(input) ?? []);
  return { entry: own(`/${main}`), files, metafile, inputs, imports: importStatements(metafile, sources) };
}

/** The key of the output file `path` (a path from the folder of the bundle) in the metafile. */
const outputKey = (path: string): string => `${OUT.slice(1)}/${path}`;

/** The modules of the tree that load with the output file `output` (a path from the folder of
 * the bundle): its inputs, and those of each output that it imports with an `import` statement,
 * again and again. */
export function loadedInputs(metafile: Metafile, output: string): Set<string> {
  const seen = new Set<string>();
  const inputs = new Set<string>();
  const visit = (key: string): void => {
    if (seen.has(key)) return;
    seen.add(key);
    const found = metafile.outputs[key];
    if (found == null) return;
    for (const input of Object.keys(found.inputs)) {
      const at = treePath(input);
      if (at != null) inputs.add(at);
    }
    for (const one of found.imports) if (one.kind === "import-statement" && one.external !== true) visit(one.path);
  };
  visit(outputKey(output));
  return inputs;
}

/** The output file of each `import()` of the bundle (a path from the folder of the bundle), by the
 * module of the tree that it is the entry of. */
export function lazyOutputs(metafile: Metafile, entry: string): Map<string, string> {
  return new Map(
    Object.entries(metafile.outputs).flatMap(([path, output]) => {
      const from = output.entryPoint == null ? null : treePath(output.entryPoint);
      return from == null || !path.endsWith(".js") || path === outputKey(entry) ? [] : [[from, own(`/${path}`)]];
    }),
  );
}

/** The code of `bundle` for `siteFiles` of `Site`: each output file with its text, its source
 * map, the module whose `import()` it is the entry of, the files that it imports with an `import`
 * statement and the modules of the tree in it; and the modules that each module of the
 * tree imports with `import()`; and each package that the player provides with the names that
 * it exports (`provided`, by package: the list of the player's build). `siteFiles` finds the files of the bundle of each video, gives
 * each its name, and writes a module of its own for each provided package. */
export function siteCode(
  { metafile, entry, files: outputs }: Pick<Bundle, "metafile" | "entry" | "files">,
  provided: Readonly<Record<string, PlayerModule>>,
): SiteCode {
  const textOf = new Map(outputs.map((file) => [file.path, file]));
  const lazy = lazyOutputs(metafile, entry);
  const moduleOf = new Map([...lazy].map(([module, output]) => [output, module]));
  const files = Object.entries(metafile.outputs).flatMap(([key, output]) => {
    if (!key.endsWith(".js")) return [];
    const path = own(`/${key}`);
    const module = moduleOf.get(path);
    const { code, map } = textOf.get(path) ?? fault(`no file ${path} in the bundle`);
    return [
      {
        path,
        module,
        imports: output.imports
          .filter((one) => one.kind === "import-statement" && one.external !== true)
          .map((one) => own(`/${one.path}`)),
        inputs: Object.keys(output.inputs).flatMap((input) => treePath(input) ?? []),
        code,
        map,
      },
    ];
  });
  const lazyImports = Object.entries(metafile.inputs).flatMap(([input, { imports }]) => {
    const module = treePath(input);
    const dynamic = imports.filter((one) => one.kind === "dynamic-import").flatMap((one) => treePath(one.path) ?? []);
    return module == null || dynamic.length === 0 ? [] : [[module, dynamic] satisfies [string, string[]]];
  });
  const packages = Object.keys(PROVIDED_IMPORTS).map(
    (name) =>
      [name, (provided[name] ?? fault(`the player provides no ${name}`)).exports] satisfies [string, readonly string[]],
  );
  return {
    entry,
    files,
    lazy: lazyImports,
    provided: packages,
  };
}

/** What the bundle with the entry file `entry` loads, for the engine (`static-chapters` and
 * `repository-warnings`): its entry file and each lazy part with the modules of the tree that
 * load with it, and the modules that each module of the tree imports with an `import` statement
 * (with the place of each statement when `statements` gives them), and whether each module is
 * a module of a package. */
export function bundleGraph(
  metafile: Metafile,
  entry: string,
  statements?: Bundle["imports"] | null | undefined,
): BundleGraph {
  const imported = new Map((statements ?? []).map((module) => [module.module, module.imports]));
  const treeImports = new Map<string, { target: string; original: string | null | undefined }[]>();
  for (const [input, { imports }] of Object.entries(metafile.inputs)) {
    const module = treePath(input);
    if (module == null) continue;
    const list = imports.flatMap((one) => {
      if (one.kind !== "import-statement") return [];
      const target = treePath(one.path);
      return target == null ? [] : [{ target, original: one.original }];
    });
    treeImports.set(module, list);
  }
  const packageModules = new Set<string>();
  for (const imports of treeImports.values()) {
    for (const one of imports) {
      if (one.original != null && !one.original.startsWith(".") && !one.original.startsWith("/")) {
        packageModules.add(one.target);
      }
    }
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const [module, imports] of treeImports) {
      if (!packageModules.has(module)) continue;
      for (const one of imports) {
        if (!packageModules.has(one.target)) {
          packageModules.add(one.target);
          grew = true;
        }
      }
    }
  }
  return {
    parts: [
      { loads: [...loadedInputs(metafile, entry)] },
      ...[...lazyOutputs(metafile, entry)].map(([module, output]) => ({
        module,
        loads: [...loadedInputs(metafile, output)],
      })),
    ],
    imports: [...treeImports].map(([module, imports]) => {
      const given = imported.get(module);
      return {
        module,
        packageModule: packageModules.has(module),
        imports: imports.map((one, index) => ({
          module: one.target,
          place: given?.[index]?.place ?? { file: module, line: 1, col: 1 },
        })),
      };
    }),
  };
}

/** The file of `subpath` (`.` or `./x`) in a package.json's `exports` (parsed by
 * `Parsers.PackageExports`): a string for the subpath, the first target of a fallback
 * list, or the `browser`/`import`/`default` condition of the subpath. */
function exportTarget(exports: PackageExports, subpath: string): string | null | undefined {
  if (typeof exports === "string") return subpath === "." ? exports : null;
  if (exports == null) return null;
  if (Array.isArray(exports)) {
    for (const one of exports) {
      const target = exportTarget(one, ".");
      if (target != null) return target;
    }
    return null;
  }
  const keys = Object.keys(exports);
  if (keys.some((key) => key.startsWith("."))) {
    const value = exports[subpath];
    return value == null ? null : exportTarget(value, ".");
  }
  for (const key of ["browser", "import", "default"]) {
    const value = exports[key];
    if (value != null) return exportTarget(value, ".");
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

/** The module file of a package folder's `subpath`, or null without a package.json there.
 * An `exports` that does not parse, and a package that gives no target of the subpath,
 * throw naming its package.json. */
async function packageModule(tree: Tree, folder: string, subpath: string): Promise<string | null | undefined> {
  const file = `${folder}/package.json`;
  const found = manifest(await tree.read(file));
  if (!found) return null;
  let target: string | null | undefined = null;
  if (found.exports != null) {
    const parsed = Parsers.PackageExports.safeParse(found.exports);
    if (!parsed.success) throw new Error(`${file}: exports: ${printErrors(parsed.errors)}`);
    target = exportTarget(parsed.data, subpath);
  }
  if (target == null) {
    if (subpath === ".") {
      if (found.module != null) target = found.module;
      else if (found.main != null) target = found.main;
    } else target = subpath;
  }
  if (target == null) throw new Error(`${file} gives no target for "${subpath}"`);
  return join(folder, target);
}

/** The module of the bare `specifier` imported by `importer`: in the `node_modules` folders
 * from the importer's folder up to the root, as Node finds it. A package that is a link to a
 * folder in the repository has the real path of that folder (`Tree.real`); any other package keeps
 * `node_modules/<name>/<path>`. */
async function resolveBare(tree: Tree, specifier: string, importer: string): Promise<string | null | undefined> {
  const { name, subpath } = packageOf(specifier);
  for (let dir = dirname(importer); ; dir = dirname(dir)) {
    const linked = dir === "" ? `node_modules/${name}` : `${dir}/node_modules/${name}`;
    // A file has one name: its real path from the tree, when the package is a link to a folder
    // in the tree (#1072).
    const found = await packageModule(tree, (await tree.real?.(linked)) ?? linked, subpath);
    if (found != null) return found;
    if (dir === "") return null;
  }
}

/** Parse package.json. Return null for missing text or a non-manifest. Invalid JSON throws. */
function manifest(text: string | null | undefined): PackageJson | null | undefined {
  if (text == null) return null;
  const json = parseJson(text);
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.PackageJson.safeParse(json.right);
  return parsed.success ? parsed.data : null;
}

/** The folders of the workspace packages: pnpm-workspace.yaml's `packages` or package.json's
 * `workspaces`, each a folder or `<folder>/*`. */
async function workspaceFolders(tree: Tree): Promise<string[]> {
  const patterns: string[] = [];
  const pnpm = await tree.read("pnpm-workspace.yaml");
  if (pnpm != null) {
    let inside = false;
    for (const line of pnpm.split("\n")) {
      if (/^packages:\s*$/.test(line)) inside = true;
      else if (/^\S/.test(line)) inside = false;
      else if (inside) {
        const item = /^\s*-\s*["']?([^"'#]+?)["']?\s*(#.*)?$/.exec(line)?.[1];
        if (item != null) patterns.push(item);
      }
    }
  }
  patterns.push(...(manifest(await tree.read("package.json"))?.workspaces ?? []));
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
export async function resolvePackage(
  tree: Tree,
  specifier: string,
  importer: string,
): Promise<string | null | undefined> {
  const installed = await resolveBare(tree, specifier, importer);
  if (installed != null) return installed;
  const { name, subpath } = packageOf(specifier);
  for (const folder of await workspaceFolders(tree)) {
    if (manifest(await tree.read(`${folder}/package.json`))?.name !== name) continue;
    return packageModule(tree, folder, subpath);
  }
  return null;
}

/** The error of a folder with no `aula.json`. */
export const noAulaJson = (folder: string): Diagnostic =>
  error(`no aula.json in ${folder}`, {
    code: "no-aula-json",
    hint: `create ${folder}/aula.json: {"entry": "./video.ts", "theme": "./theme.ts", "language": "en"}. "entry" names the module whose default export is AulaVideo(...) or AulaSeries(...).`,
  });

/** The hint of an entry module whose default export is not a video or a series. */
export const ENTRY_HINT =
  "write `export default AulaVideo({ id, title, music, chapters })`, `export default AulaSeries({ id, title, videos })` or `export default AulaLibrary({ id, title, series })`";

/** Bundles the module `entry` (a path from the root of `tree`) of `tree`, with the modules that
 * it imports, into one canonical `RepositoryBundle` with the bundler of the run. Used by
 * `aula build` and (for `.zip` files) the browser. Throws when the tree has no
 * `entry` module. */
export async function bundleRepository(
  capabilities: Capabilities<EsbuildCapability | RunStorageCapability>,
  tree: Tree,
  name: string,
  entry: string,
): Promise<Either<Diagnostic[], BundledRepository>> {
  if ((await tree.read(entry)) == null) throw new Error(`no ${entry} in ${name}`);
  const bundled = await bundle(capabilities, tree, entry, PROVIDED_IMPORTS);
  if (bundled._tag === "Left") return bundled;
  const { inputs, broken, ...split } = bundled.right;
  return { _tag: "Right", right: { bundle: { name, ...split }, inputs, broken } };
}
