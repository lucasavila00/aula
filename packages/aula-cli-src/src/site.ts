// `aula site`: a website of the projects of a playlist folder, as plain files. The folder is copied
// as it is, with the packages that its projects import (`node_modules/<name>/`, found as `aula
// bundle` finds them), beside the built web app (packages/aula-web-pages, in web/site/), which
// opens that tree at start. The page needs no server code: a static host serves it. The projects,
// their order and their sections are not written down: the page finds them in the tree with
// `projectModules`, as `aula web` does.
//
// The output:
// - `index.html` and `assets/`: the web app. `index.html` has the site's title (and `<base>`).
// - `tree/`: the files of the playlist folder, and the packages in `tree/node_modules/`.
// - `tree.json`: the name of the folder and the paths of the files of `tree/` (a static host
//   cannot list a folder).
// - `aula-voice.avw`: the narrator's weight file, from the model cache.

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import { fault } from "@beff/aula/errors";
import { type ProjectModule, projectModules } from "@beff/aula-bundle";
import { packageFiles } from "@beff/aula-bundle/zip";
import { AULA_VOICE_WEIGHTS } from "@beff/aula-narration";
import { Problems, wrongArgument } from "@beff/aula-project";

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

/** The packages that the projects import, as paths of the tree and the files they are read from
 * (absolute paths). A package is at `node_modules/` of the tree, one copy for all the projects,
 * so that they share it. When two projects import one package with different files (a package
 * of a section folder over the one of the playlist folder, say), the second project has its whole
 * package in its own folder, where the bundler finds it first. */
async function packages(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  modules: readonly ProjectModule[],
): Promise<Map<string, string>> {
  const root = path.parse(folder).root;
  const home = path.relative(root, folder).split(path.sep).join("/");
  const tree = diskTree(capabilities, root);
  const files = new Map<string, string>();
  const esbuild = await import("esbuild-wasm");
  try {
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
  } finally {
    await esbuild.stop();
  }
  return files;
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
  for (const [at, from] of await packages(capabilities, folder, listed.right)) files.set(at, from);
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
  const paths = [...files.keys()].toSorted();
  await capabilities.fs.writeFile(path.join(out, "index.html"), html);
  await capabilities.fs.writeFile(
    path.join(out, "tree.json"),
    JSON.stringify({ name: path.basename(folder), files: paths }),
  );
  await capabilities.fs.writeFile(path.join(out, AULA_VOICE_WEIGHTS.path), weights);
  capabilities.log.out(
    `${out}: ${String(listed.right.length)} projects, ${String(files.size)} files, ${String(Math.ceil(bytes / 1024))} kB`,
  );
  return true;
}
