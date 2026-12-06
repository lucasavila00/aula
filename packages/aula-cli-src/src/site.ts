// `aula site`: a static website of the projects of a playlist folder. Node bundles the workspace
// once at build time into the single canonical `WorkspaceBundle` (`bundle.json`), beside the built
// web app (packages/aula-web-pages, in web/site/), static media files (`media/`), and the narrator
// weight file (`AULA_VOICE_WEIGHTS.path`, content-hashed). The page needs no server code and never
// loads `esbuild-wasm` unless the viewer opens a `.zip` file.
//
// The output:
// - `index.html` and `assets/`: the web app. `index.html` has the site's title (and `<base>`).
// - `bundle.json`: the canonical `WorkspaceBundle` (name, projects, bundled ESM code, source map),
//   plus the precomputed `videos` list (so the sidebar renders before the engine loads) and the
//   list of static `media` asset paths.
// - `media/`: only the static media assets (clips and pictures) used by projects, never `.ts`
//   sources or `node_modules/`.
// - `aula-voice-<hash>.avw`: the narrator's weight file, from the model cache (hash = first 12
//   hex digits of its SHA-256).

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import { fault } from "@beff/aula-core/errors";
import { v8Frames } from "@beff/aula-core/run";
import {
  bundleProjects,
  bundleWorkspace,
  type ImportMap,
  type ProjectModule,
  projectModules,
  type WorkspaceBundle,
} from "@beff/aula-bundle";
import { AULA_VOICE_WEIGHTS } from "@beff/aula-narration";
import {
  listedProjects,
  loadBuiltProjects,
  type LocalProject,
  type ModulesLike,
  Problems,
  type Video,
  workspaceHost,
  wrongArgument,
} from "@beff/aula-project";

import { createNodeBundler, nodeTree } from "./bundler.ts";
import type { FsCapability, LogCapability, WeightsCapability } from "./capabilities.ts";
import { PACKAGE } from "./package.ts";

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

/** What the command writes in the output folder (plus legacy `tree` / `tree.json` from older
 * builds): it removes them before writing the new site. Weight files use a content-hashed name
 * (`aula-voice-<hash>.avw`); older fixed or hashed names are removed too. */
const WRITTEN = ["index.html", "assets", "bundle.json", "media", "tree", "tree.json"];
const WEIGHT_FILE = /^aula-voice(-[0-9a-f]+)?\.avw$/;

/** Static media file extensions that `embed` clips and `m.Image` pictures accept. */
const MEDIA_FILE = /\.(mp4|webm|wav|mp3|png|jpe?g|webp|gif|svg)$/i;

const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** `index.html` of the page, with the site's title and, with a base path, `<base href>`. */
export function pageHtml(html: string, title: string, base: string | null): string {
  const titled = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  if (base === null) return titled;
  return titled.replace("<head>", () => `<head>\n    <base href="${escapeHtml(base)}" />`);
}

/** The files under `folder`, as paths from it with `/`: not hidden files, not `node_modules`. */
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

/** The static media files inside the projects of `folder`, as sorted workspace-relative paths. */
async function mediaFiles(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  projects: readonly ProjectModule[],
): Promise<string[]> {
  const folders = projects.map(({ module }) => path.posix.dirname(module));
  const inProject = (file: string): boolean => folders.some((own) => own === "." || file.startsWith(`${own}/`));
  return (await walk(capabilities, folder)).filter((file) => MEDIA_FILE.test(file) && inProject(file)).toSorted();
}

/** Stub for `@beff/aula-method` while reading project metadata: `loadBuiltProjects` only reads
 * `defineProject` (title, chapters) and never runs chapter checks. Keeping it external avoids
 * importing the userspace `@beff/aula-method` package from the CLI. */
const METHOD_STUB = "export const paragraph = () => () => ({});\n";

/** Loads the site's projects from the already-built `WorkspaceBundle`. */
async function loadSiteProjects(
  capabilities: Capabilities<FsCapability>,
  workspaceBundle: WorkspaceBundle,
): Promise<LocalProject[]> {
  const scratch = await capabilities.fs.mkdtemp(path.join(os.tmpdir(), "aula-site-videos-"));
  let count = 0;
  try {
    const method = path.join(scratch, "aula-method.mjs");
    await capabilities.fs.writeFile(method, METHOD_STUB);
    // Prefer the CLI's bundled public entry (published CLI has no `@beff/aula` dependency);
    // fall back to resolving the workspace package when running from sources.
    const bundledAula = path.join(path.dirname(fileURLToPath(import.meta.url)), "aula.js");
    const player: ImportMap = {
      "@beff/aula": existsSync(bundledAula) ? pathToFileURL(bundledAula).href : import.meta.resolve("@beff/aula"),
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
    const loaded = await loadBuiltProjects(workspaceBundle, workspaceHost(v8Frames), modules, player);
    if (loaded._tag === "Left") throw new Problems(loaded.left);
    return loaded.right;
  } finally {
    await capabilities.fs.rm(scratch, { recursive: true, force: true });
  }
}

/** Precomputes `bundle.json`'s `videos` list from loaded projects (drafts already filtered). */
const videosOf = (projects: readonly LocalProject[]): Video[] =>
  projects.map(({ name: projectName, title, section }) => ({
    name: projectName,
    title,
    ...(section === undefined ? {} : { section }),
  }));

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

/** `aula site`: writes the static site of the playlist folder into `out`, with a single prebuilt
 * `bundle.json` and any static media files in `media/`. */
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
  const tree = nodeTree(capabilities, folder);
  const folderName = path.basename(folder);
  const listed = await projectModules(tree, folderName);
  if (listed._tag === "Left") throw new Problems(listed.left);
  if (listed.right.length === 0) {
    throw wrongArgument(
      `no project in ${folder}: run from a project or playlist folder, or pass it (for example: aula site examples site-out)`,
    );
  }
  const bundler = createNodeBundler();
  let workspaceBundle: WorkspaceBundle;
  let videos: Video[];
  try {
    const bundled = await bundleWorkspace(bundler, tree, folderName);
    if (bundled._tag === "Left") throw new Problems(bundled.left);
    workspaceBundle = bundled.right.bundle;
    const loaded = await loadSiteProjects(capabilities, workspaceBundle);
    const published = listedProjects(loaded);
    if (published.length === 0) {
      throw wrongArgument(
        `no published project in ${folder}`,
        "give a folder with at least one project that is not draft: true, or open a draft by its folder path",
      );
    }
    if (published.length !== loaded.length) {
      const keep = new Set(published.map((project) => project.name));
      const filtered = workspaceBundle.projects.filter((project) => keep.has(project.name));
      const rebundled = await bundleProjects(bundler, tree, folderName, filtered);
      if (rebundled._tag === "Left") throw new Problems(rebundled.left);
      workspaceBundle = rebundled.right.bundle;
    }
    videos = videosOf(published);
  } finally {
    await bundler.stop();
  }
  const media = await mediaFiles(capabilities, folder, workspaceBundle.projects);
  const bundleJson = JSON.stringify({ ...workspaceBundle, videos, media });
  const weights = await capabilities.weights();
  const page = await pageFiles(capabilities);
  const html = pageHtml(await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8"), title, base);

  await capabilities.fs.mkdir(out, { recursive: true });
  for (const name of WRITTEN) await capabilities.fs.rm(path.join(out, name), { recursive: true, force: true });
  for (const entry of await capabilities.fs.readdir(out, { withFileTypes: true })) {
    if (entry.isFile() && WEIGHT_FILE.test(entry.name)) {
      await capabilities.fs.rm(path.join(out, entry.name), { force: true });
    }
  }
  let bytes = weights.length + Buffer.byteLength(html) + Buffer.byteLength(bundleJson);
  const copy = async (from: string | URL, to: string): Promise<void> => {
    const data = await capabilities.fs.readFile(from);
    bytes += data.length;
    await capabilities.fs.mkdir(path.dirname(to), { recursive: true });
    await capabilities.fs.writeFile(to, data);
  };
  for (const file of page) if (file !== "index.html") await copy(path.join(PAGE_FOLDER, file), path.join(out, file));
  for (const file of media) await copy(path.join(folder, file), path.join(out, "media", file));
  await capabilities.fs.writeFile(path.join(out, "index.html"), html);
  await capabilities.fs.writeFile(path.join(out, "bundle.json"), bundleJson);
  await capabilities.fs.writeFile(path.join(out, AULA_VOICE_WEIGHTS.path), weights);
  capabilities.log.out(
    `${out}: ${String(workspaceBundle.projects.length)} projects, ${String(1 + media.length)} files, ${String(Math.ceil(bytes / 1024))} kB`,
  );
  return true;
}
