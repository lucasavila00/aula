// `aula site`: a static website of the projects of a project or playlist folder. Node bundles the workspace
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
// - `media/`: only the static media assets (clips, pictures and fonts) used by projects, never `.ts`
//   sources or `node_modules/`.
// - `aula-voice-<hash>.avw`: the narrator's weight file, from the model cache (hash = first 12
//   hex digits of its SHA-256).
// - `music/<release>/`: the stem files of the music beds of the projects (`musicPath`), from the
//   model cache. Only the stems that the seeds of the projects pick.

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import { fault } from "@beff/aula-core/errors";
import { fontFileProblem, loadEngine } from "@beff/aula-core/run";
import { type ProjectModule } from "@beff/aula-bundle";
import { AULA_VOICE_WEIGHTS, musicPath, pickBed, type StemFile } from "@beff/aula-narration";
import { type LocalProject, type Video, wrongArgument } from "@beff/aula-project";

import type { FsCapability, LogCapability, MusicFilesCapability, WeightsCapability } from "./capabilities.ts";
import { PACKAGE } from "./package.ts";
import { resolveRootProjects } from "./workspace-load.ts";

/** The options of `aula site`: absolute folders, the title, the base path (null: none), and
 * whether draft projects are included. */
export interface SiteOptions {
  folder: string;
  out: string;
  title: string;
  base: string | null;
  includeDrafts?: boolean;
}

/** The folder of the built page. */
const PAGE = new URL("web/site/", PACKAGE);
const PAGE_FOLDER = fileURLToPath(PAGE);

/** What the command writes in the output folder (plus legacy `tree` / `tree.json` from older
 * builds): it removes them before writing the new site. Weight files use a content-hashed name
 * (`aula-voice-<hash>.avw`); older fixed or hashed names are removed too. */
const WRITTEN = ["index.html", "assets", "bundle.json", "media", "music", "tree", "tree.json"];

/** The stem files of the beds of `projects`, each one time. */
function musicFiles(projects: readonly LocalProject[]): StemFile[] {
  const files = new Map<string, StemFile>();
  for (const { music } of projects) {
    if (music === false) continue;
    for (const file of pickBed(music.seed)) files.set(file.path, file);
  }
  return [...files.values()].toSorted((a, b) => a.path.localeCompare(b.path));
}
const WEIGHT_FILE = /^aula-voice(-[0-9a-f]+)?\.avw$/;

/** Static media file extensions that `embed` clips and `m.Image` pictures accept. Font files are
 * found by their first bytes, as the engine reads them (`fontFileProblem`). */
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
  await loadEngine();
  const media: string[] = [];
  for (const file of await walk(capabilities, folder)) {
    if (!inProject(file)) continue;
    if (MEDIA_FILE.test(file)) media.push(file);
    else if (fontFileProblem(await capabilities.fs.readFile(path.join(folder, file))) === undefined) media.push(file);
  }
  return media.toSorted();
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

/** `aula site`: writes the static site of the folder into `out`, with a single prebuilt
 * `bundle.json` and any static media files in `media/`. */
export async function site(
  capabilities: Capabilities<FsCapability | LogCapability | MusicFilesCapability | WeightsCapability>,
  options: SiteOptions,
): Promise<boolean> {
  const { folder, out, title, base, includeDrafts = false } = options;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give a project or playlist folder");
  }
  if (inside(folder, out) || inside(out, folder)) {
    throw wrongArgument(
      "the output folder and the root folder hold each other",
      "give an output folder that is outside the root folder",
    );
  }
  const { projects, bundle: workspaceBundle } = await resolveRootProjects(capabilities, folder, includeDrafts);
  if (projects.length === 0) return true;
  const videos = videosOf(projects);
  const media = await mediaFiles(capabilities, folder, workspaceBundle.projects);
  const bundleJson = JSON.stringify({ ...workspaceBundle, videos, media });
  const weights = await capabilities.weights();
  const stems = musicFiles(projects);
  const stemBytes = await capabilities.musicFiles(stems);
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
  for (const [i, file] of stems.entries()) {
    const data = stemBytes[i] ?? new Uint8Array();
    const to = path.join(out, musicPath(file));
    bytes += data.length;
    await capabilities.fs.mkdir(path.dirname(to), { recursive: true });
    await capabilities.fs.writeFile(to, data);
  }
  capabilities.log.out(
    `${out}: ${String(workspaceBundle.projects.length)} projects, ${String(1 + media.length + stems.length)} files, ${String(Math.ceil(bytes / 1024))} kB`,
  );
  return true;
}
