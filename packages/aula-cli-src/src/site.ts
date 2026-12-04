// `aula site`: a website of the projects of a playlist folder, as plain files. The folder is copied
// as it is, with the packages that its projects import (`node_modules/<name>/`, found as `aula
// bundle` finds them), beside the built web app (packages/aula-web-pages, in web/site/), which
// opens that tree at start. The page needs no server code: a static host serves it. `tree.json`
// also carries the precomputed `videos` list (names, titles, sections and order) so the page can
// render the sidebar before loading esbuild or the engine.
//
// The output:
// - `index.html` and `assets/`: the web app. `index.html` has the site's title (and `<base>`).
// - `tree/`: the files of the playlist folder, and the packages in `tree/node_modules/`.
// - `tree.json`: the name of the folder, the paths of the files of `tree/` (a static host cannot
//   list a folder), and the precomputed `videos` list.
// - `aula-voice.avw`: the narrator's weight file, from the model cache.

import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import { fault } from "@beff/aula/errors";
import { v8Frames } from "@beff/aula/run";
import { type Esbuild, type ImportMap, pathsTree, type ProjectModule, projectModules } from "@beff/aula-bundle";
import { packageFiles } from "@beff/aula-bundle/zip";
import { AULA_VOICE_WEIGHTS } from "@beff/aula-narration";
import { loadProjects, type ModulesLike, Problems, type Video, workspaceHost, wrongArgument } from "@beff/aula-project";

import type { FsCapability, LogCapability, WeightsCapability } from "./capabilities.ts";
import { PACKAGE } from "./package.ts";
import { diskTree } from "./project-zip.ts";

/** The options of `aula site`: absolute folders, the title, and the base path (null: none). */
export interface SiteOptions {
  folder: string;
  out: string;
  title: string;
  base: string | null;
}

/** The folder of the built page. */
const PAGE = new URL("web/site/", PACKAGE);
const PAGE_FOLDER = fileURLToPath(PAGE);

/** What the command writes in the output folder, besides the page's own files: it removes the
 * old ones before it writes. */
const WRITTEN = ["index.html", "assets", "tree", "tree.json", AULA_VOICE_WEIGHTS.path];

const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** `index.html` of the page, with the site's title and, with a base path, `<base href>`. */
export function pageHtml(html: string, title: string, base: string | null): string {
  const titled = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  if (base === null) return titled;
  return titled.replace("<head>", () => `<head>\n    <base href="${escapeHtml(base)}" />`);
}

/** The files under `folder`, as paths from it with `/`: not hidden files, not `node_modules`
 * (the packages come from the imports of the projects). */
async function walk(capabilities: Capabilities<FsCapability>, folder: string, from = ""): Promise<string[]> {
  const found: string[] = [];
  const entries = await capabilities.fs.readdir(path.join(folder, from), { withFileTypes: true });
  for (const entry of entries.toSorted((a, b) => (a.name < b.name ? -1 : 1))) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const at = from === "" ? entry.name : `${from}/${entry.name}`;
    const stat = await capabilities.fs.stat(path.join(folder, at));
    if (stat.isDirectory()) found.push(...(await walk(capabilities, folder, at)));
    else if (stat.isFile()) found.push(at);
  }
  return found;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The folder of the package that holds `at`, a path in `node_modules/`. */
const packageOf = (at: string): string => /^node_modules\/(?:@[^/]+\/)?[^/]+/.exec(at)?.[0] ?? at;

/** Whether `files` has, for `at`, a file with other bytes than `source`. */
async function differs(
  capabilities: Capabilities<FsCapability>,
  files: ReadonlyMap<string, string>,
  at: string,
  source: string,
): Promise<boolean> {
  const kept = files.get(at);
  if (kept === undefined || kept === source) return false;
  const [a, b] = await Promise.all([capabilities.fs.readFile(kept), capabilities.fs.readFile(source)]);
  return !sameBytes(new Uint8Array(a), new Uint8Array(b));
}

/** Stub for `@beff/aula-method` while reading project metadata: `loadProjects` only reads
 * `defineProject` (title, chapters) and never runs chapter checks. Keeping it external avoids
 * importing the userspace `@beff/aula-method` package from the CLI. */
const METHOD_STUB = "export const findings = () => [];\nexport const paragraph = () => () => ({});\n";

/** The packages that the projects import, as paths of the tree and the files they are read from
 * (absolute paths). A package is at `node_modules/` of the tree, one copy for all the projects,
 * so that they share it. When two projects import one package with different files (a package
 * of a section folder over the one of the playlist folder, say), the second project has its whole
 * package in its own folder, where the bundler finds it first. */
async function packages(
  capabilities: Capabilities<FsCapability>,
  esbuild: Esbuild,
  folder: string,
  modules: readonly ProjectModule[],
): Promise<Map<string, string>> {
  const root = path.parse(folder).root;
  const home = path.relative(root, folder).split(path.sep).join("/");
  const tree = diskTree(capabilities, root);
  const files = new Map<string, string>();
  for (const { module } of modules) {
    const own = path.posix.dirname(module);
    const project = own === "." ? home : `${home}/${own}`;
    const found = await packageFiles(esbuild, tree, project);
    if (found._tag === "Left") throw new Problems(found.left);
    const apart = new Set<string>();
    for (const [at, from] of found.right) {
      if (await differs(capabilities, files, at, path.join(root, from))) apart.add(packageOf(at));
    }
    for (const [at, from] of found.right) {
      files.set(apart.has(packageOf(at)) ? `${own}/${at}` : at, path.join(root, from));
    }
  }
  return files;
}

/** Loads the site's projects from the collected tree to precompute `tree.json`'s `videos` list
 * (name, title, optional section) in playlist order. */
async function listVideos(
  capabilities: Capabilities<FsCapability>,
  esbuild: Esbuild,
  name: string,
  paths: readonly string[],
  files: ReadonlyMap<string, string>,
): Promise<Video[]> {
  const tree = pathsTree(paths, async (at) => {
    const from = files.get(at);
    return from === undefined ? null : capabilities.fs.readFile(from, "utf8");
  });
  const workspace = {
    name: () => Promise.resolve(name),
    read: (at: string) => tree.read(at),
    list: (folder: string) => tree.list(folder),
  };
  const scratch = await capabilities.fs.mkdtemp(path.join(os.tmpdir(), "aula-site-videos-"));
  let count = 0;
  try {
    const method = path.join(scratch, "aula-method.mjs");
    await capabilities.fs.writeFile(method, METHOD_STUB);
    const player: ImportMap = {
      "@beff/aula": import.meta.resolve("@beff/aula"),
      "@beff/aula-method": pathToFileURL(method).href,
    };
    const modules: ModulesLike = {
      load: async ({ code }) => {
        count += 1;
        const file = path.join(scratch, `bundle-${String(count)}.mjs`);
        await capabilities.fs.writeFile(file, code);
        const url = pathToFileURL(file).href;
        return { url, exports: (await import(url)) as unknown };
      },
    };
    const loaded = await loadProjects(workspace, workspaceHost(v8Frames), modules, esbuild, player);
    if (loaded._tag === "Left") throw new Problems(loaded.left);
    return loaded.right.map(({ name: projectName, title, section }) => ({
      name: projectName,
      title,
      ...(section === undefined ? {} : { section }),
    }));
  } finally {
    await capabilities.fs.rm(scratch, { recursive: true, force: true });
  }
}

/** The files of the page, as paths from its folder. */
async function pageFiles(capabilities: Capabilities<FsCapability>): Promise<string[]> {
  if (!capabilities.fs.existsSync(new URL("index.html", PAGE))) {
    fault("the site page is not built", "run `pnpm --filter aula-web-pages build`");
  }
  return walk(capabilities, PAGE_FOLDER);
}

const inside = (outer: string, inner: string): boolean => {
  const relative = path.relative(outer, inner);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

/** `aula site`: writes the site of the playlist folder into `out`. It prints the path, the
 * number of projects and files, and the size. */
export async function site(
  capabilities: Capabilities<FsCapability | LogCapability | WeightsCapability>,
  options: SiteOptions,
): Promise<boolean> {
  const { folder, out, title, base } = options;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give the playlist folder: the folder of the projects");
  }
  if (inside(folder, out) || inside(out, folder)) {
    throw wrongArgument(
      "the output folder and the playlist folder hold each other",
      "give an output folder that is outside the playlist folder",
    );
  }
  const listed = await projectModules(diskTree(capabilities, folder), path.basename(folder));
  if (listed._tag === "Left") throw new Problems(listed.left);
  if (listed.right.length === 0) {
    throw wrongArgument(
      `no project in ${folder}`,
      "give a folder that has index.ts, or whose subfolders have index.ts",
    );
  }
  const own = await walk(capabilities, folder);
  const files = new Map<string, string>(own.map((file) => [file, path.join(folder, file)]));
  const folderName = path.basename(folder);
  const esbuild = await import("esbuild-wasm");
  let paths: string[];
  let videos: Video[];
  try {
    for (const [at, from] of await packages(capabilities, esbuild, folder, listed.right)) files.set(at, from);
    paths = [...files.keys()].toSorted();
    videos = await listVideos(capabilities, esbuild, folderName, paths, files);
  } finally {
    await esbuild.stop();
  }
  const weights = await capabilities.weights();
  const page = await pageFiles(capabilities);
  const html = pageHtml(await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8"), title, base);

  await capabilities.fs.mkdir(out, { recursive: true });
  for (const name of WRITTEN) await capabilities.fs.rm(path.join(out, name), { recursive: true, force: true });
  let bytes = weights.length + html.length;
  const copy = async (from: string | URL, to: string): Promise<void> => {
    const data = await capabilities.fs.readFile(from);
    bytes += data.length;
    await capabilities.fs.mkdir(path.dirname(to), { recursive: true });
    await capabilities.fs.writeFile(to, data);
  };
  for (const file of page) if (file !== "index.html") await copy(path.join(PAGE_FOLDER, file), path.join(out, file));
  for (const [at, from] of files) await copy(from, path.join(out, "tree", at));
  await capabilities.fs.writeFile(path.join(out, "index.html"), html);
  await capabilities.fs.writeFile(
    path.join(out, "tree.json"),
    JSON.stringify({ name: folderName, files: paths, videos }),
  );
  await capabilities.fs.writeFile(path.join(out, AULA_VOICE_WEIGHTS.path), weights);
  capabilities.log.out(
    `${out}: ${String(listed.right.length)} projects, ${String(files.size)} files, ${String(Math.ceil(bytes / 1024))} kB`,
  );
  return true;
}
