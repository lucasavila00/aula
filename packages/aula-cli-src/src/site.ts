// `aula site`: a static website of the projects of a project or playlist folder. Node bundles the workspace
// once at build time into the single canonical `WorkspaceBundle` (`bundle.json`), beside the built
// web app (packages/aula-web-pages, in web/site/) and static media files (`media/`). The page needs
// no server code and never loads `esbuild-wasm` unless the viewer opens a `.zip` file. The site has
// no narrator weight file and no music stems: the page loads them from their hosts (#956). With
// `--copy-assets` (#958), the site has the hosted files that its projects use, in `aula-assets/`, and
// the page loads them from there: the site needs no host of aula.
//
// The output:
// - `index.html` and `assets/`: the web app. `index.html` has the site's title (and `<base>`).
// - `<video>/index.html` for each video (#904), where `<video>` is the name of the project: the same
//   app, with a `<base href>` at the site root (`../`, or the `--base` path), the video's title
//   and its Open Graph tags. The app opens the video of its URL (aula-app's route.ts).
// - `bundle.json`: the canonical `WorkspaceBundle` (name, projects, bundled ESM code, source map),
//   plus the precomputed `videos` list (so the sidebar renders before the engine loads) and the
//   list of static `media` asset paths.
// - `media/`: only the static media assets (clips, pictures and fonts) used by projects, never `.ts`
//   sources or `node_modules/`.
// - `aula-assets/<sha256>/<file>`, only with `--copy-assets`: the files of the voices and the stems
//   of the music beds of the projects (`projectFiles`), from the CLI's asset cache.

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import { fault } from "@beff/aula-core/errors";
import { HOSTS_ID, projectFiles, SITE_ASSETS } from "@beff/aula-narration";
import { fontFileProblem, loadEngine } from "@beff/aula-core/run";
import { type ProjectModule } from "@beff/aula-bundle";
import { packageAssets } from "@beff/aula-bundle/assets";
import type { Voice } from "@beff/aula-core";
import { type LocalProject, type Video, wrongArgument } from "@beff/aula-project";

import type { FsCapability, HostedFilesCapability, LogCapability } from "./capabilities.ts";
import { nodeTree } from "./bundler.ts";
import { PACKAGE, packageFile, sharedFiles } from "./package.ts";
import { resolveRootProjects } from "./workspace-load.ts";

/** The options of `aula site`: absolute folders, the title, the base path (null: none), whether
 * draft projects are included, and whether the site has the hosted files (`--copy-assets`). */
export interface SiteOptions {
  folder: string;
  out: string;
  title: string;
  base: string | null;
  includeDrafts?: boolean;
  copyAssets?: boolean;
  /** `--voice`: the voice of "Use recommended" in the player for each project (#934). */
  voice?: Voice | undefined;
}

/** The folder of the built page. */
const PAGE = new URL("web/site/", PACKAGE);
const PAGE_FOLDER = fileURLToPath(PAGE);

/** What the command writes in the output folder, and what older versions wrote there (`tree`,
 * `tree.json`, `music/` and the weight files `aula-voice-<hash>.avw`): it removes them before
 * writing the new site. */
const WRITTEN = [
  "index.html",
  "isolation.js",
  "assets",
  "bundle.json",
  "media",
  "aula-assets",
  "music",
  "tree",
  "tree.json",
];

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

/** The name of the meta tag of the site's voice (`--voice`): the page reads it (aula-app). */
const VOICE_META = "aula-voice";

/** `html` with the site's voice in a meta tag, when the site has one. */
export function withVoice(html: string, voice: Voice | undefined): string {
  if (voice === undefined) return html;
  return html.replace(/<\/title>/, () => `</title>\n    <meta name="${VOICE_META}" content="${escapeHtml(voice)}" />`);
}

/** The element of the page's hosts (`HOSTS_ID`): its JSON is the base URL of each family of hosted
 * files. */
const HOSTS = new RegExp(`(<script id="${HOSTS_ID}"[^>]*>)([^<]*)(</script>)`);

/** `html` with each host of the page at `SITE_ASSETS`: the page loads the hosted files from the
 * site (`--copy-assets`). Each host is relative, so it follows the page's `<base href>`. */
function siteHosts(html: string): string {
  const found = HOSTS.exec(html);
  if (!found) return fault("the site page has no hosts", "run `pnpm --filter aula-web-pages build`");
  const hosts: unknown = JSON.parse(found[2] ?? "");
  if (typeof hosts !== "object" || hosts === null) return fault("the hosts of the site page are not an object");
  const local = JSON.stringify(Object.fromEntries(Object.keys(hosts).map((family) => [family, SITE_ASSETS])));
  return html.replace(HOSTS, (_, open: string, _json: string, close: string) => `${open}${local}${close}`);
}

/** The Open Graph tags of a video page: its title and, when it has one, the text of its first
 * paragraph. */
const openGraph = (title: string, description: string | null): string =>
  [
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    ...(description === null ? [] : [`<meta property="og:description" content="${escapeHtml(description)}" />`]),
  ]
    .map((tag) => `\n    ${tag}`)
    .join("");

/** `<video>/index.html` of the page: the video's title and Open Graph tags, and a `<base href>`
 * at the site root (`base`, or `../` with no base path). */
export function videoHtml(
  html: string,
  video: { title: string; description: string | null },
  base: string | null,
): string {
  return pageHtml(html, video.title, base ?? "../").replace(
    /<\/title>/,
    () => `</title>${openGraph(video.title, video.description)}`,
  );
}

/** The text of the first paragraph of `project`, or null when it has none. */
function firstParagraph(project: LocalProject): string | null {
  const script = project.script();
  if (script._tag === "Left") return null;
  for (const cue of script.right.script.flat()) if (cue.kind === "paragraph") return cue.text;
  return null;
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

/** The files of the page, as paths from its folder, each with the URL to read it from: the npm
 * package ships a file of the page that is the same as another file of the package one time
 * (`packageFile`). */
async function pageFiles(capabilities: Capabilities<FsCapability>): Promise<{ file: string; from: URL }[]> {
  if (!capabilities.fs.existsSync(new URL("index.html", PAGE))) {
    fault("the site page is not built", "run `pnpm --filter aula-web-pages build`");
  }
  const shared = await sharedFiles(capabilities);
  const own = "web/site/";
  const elsewhere = Object.keys(shared)
    .filter((file) => file.startsWith(own))
    .map((file) => file.slice(own.length));
  return [...(await walk(capabilities, PAGE_FOLDER)), ...elsewhere]
    .toSorted()
    .map((file) => ({ file, from: packageFile(shared, own + file) }));
}

/** The names of the videos of the site that an older run wrote in `out` (its `bundle.json`): their
 * pages go before the new run writes its own. */
async function olderVideos(capabilities: Capabilities<FsCapability>, out: string): Promise<string[]> {
  const file = path.join(out, "bundle.json");
  if (!capabilities.fs.existsSync(file)) return [];
  const parsed: { videos?: Video[] } = JSON.parse(await capabilities.fs.readFile(file, "utf8"));
  return (parsed.videos ?? []).map((video) => video.name).filter((name) => name !== "" && !/[\\/]|^\.\.?$/.test(name));
}

const inside = (outer: string, inner: string): boolean => {
  const relative = path.relative(outer, inner);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

/** `aula site`: writes the static site of the folder into `out`, with a single prebuilt
 * `bundle.json` and any static media files in `media/`. */
export async function site(
  capabilities: Capabilities<FsCapability | HostedFilesCapability | LogCapability>,
  options: SiteOptions,
): Promise<boolean> {
  const { folder, out, title, base, includeDrafts = false, copyAssets = false, voice } = options;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give a project or playlist folder");
  }
  if (inside(folder, out) || inside(out, folder)) {
    throw wrongArgument(
      "the output folder and the root folder hold each other",
      "give an output folder that is outside the root folder",
    );
  }
  const { projects, bundle: workspaceBundle, inputs } = await resolveRootProjects(capabilities, folder, includeDrafts);
  if (projects.length === 0) return true;
  const videos = videosOf(projects);
  const tree = nodeTree(capabilities, folder);
  const projectFolders = workspaceBundle.projects
    .map(({ module }) => path.posix.dirname(module))
    .map((f) => (f === "." ? "" : f));
  const kits = await packageAssets(tree, inputs, projectFolders);
  const media = [
    ...(await mediaFiles(capabilities, folder, workspaceBundle.projects)),
    ...kits.flatMap((k) => k.files),
  ];
  const bundleJson = JSON.stringify({ ...workspaceBundle, videos, media });
  const page = await pageFiles(capabilities);
  const pageIndex = await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8");
  const built = withVoice(copyAssets ? siteHosts(pageIndex) : pageIndex, voice);
  const html = pageHtml(built, title, base);
  // The hosted files of the projects, from the asset cache (`pickBed` runs in the engine).
  await loadEngine();
  const hosted = copyAssets ? projectFiles(projects, voice) : [];
  const hostedBytes = copyAssets ? await capabilities.hostedFiles(hosted) : [];
  const videoPages = projects.map((project) => ({
    name: project.name,
    html: videoHtml(built, { title: project.title, description: firstParagraph(project) }, base),
  }));

  await capabilities.fs.mkdir(out, { recursive: true });
  // The video pages of an older run: the videos of its `bundle.json`.
  for (const name of await olderVideos(capabilities, out)) {
    const older = path.join(out, name);
    await capabilities.fs.rm(path.join(older, "index.html"), { force: true });
    // Only an empty folder goes: a folder with other files stays.
    if (capabilities.fs.existsSync(older) && (await capabilities.fs.stat(older)).isDirectory()) {
      if ((await capabilities.fs.readdir(older)).length === 0) await capabilities.fs.rm(older, { recursive: true });
    }
  }
  for (const name of WRITTEN) await capabilities.fs.rm(path.join(out, name), { recursive: true, force: true });
  for (const entry of await capabilities.fs.readdir(out, { withFileTypes: true })) {
    if (entry.isFile() && WEIGHT_FILE.test(entry.name)) {
      await capabilities.fs.rm(path.join(out, entry.name), { force: true });
    }
  }
  let bytes = Buffer.byteLength(html) + Buffer.byteLength(bundleJson);
  const copy = async (from: string | URL, to: string): Promise<void> => {
    const data = await capabilities.fs.readFile(from);
    bytes += data.length;
    await capabilities.fs.mkdir(path.dirname(to), { recursive: true });
    await capabilities.fs.writeFile(to, data);
  };
  for (const { file, from } of page) if (file !== "index.html") await copy(from, path.join(out, file));
  // A file of a package (`node_modules/<name>/…`) is read where the tree finds the package.
  for (const file of media) await copy(tree.diskPath(file) ?? path.join(folder, file), path.join(out, "media", file));
  for (const [i, file] of hosted.entries()) {
    const to = path.join(out, SITE_ASSETS, file.path);
    const data = hostedBytes[i] ?? fault(`no bytes of ${file.path}`);
    bytes += data.length;
    await capabilities.fs.mkdir(path.dirname(to), { recursive: true });
    await capabilities.fs.writeFile(to, data);
  }
  await capabilities.fs.writeFile(path.join(out, "index.html"), html);
  for (const video of videoPages) {
    await capabilities.fs.mkdir(path.join(out, video.name), { recursive: true });
    await capabilities.fs.writeFile(path.join(out, video.name, "index.html"), video.html);
    bytes += Buffer.byteLength(video.html);
  }
  await capabilities.fs.writeFile(path.join(out, "bundle.json"), bundleJson);
  capabilities.log.out(
    `${out}: ${String(workspaceBundle.projects.length)} projects, ${String(media.length + hosted.length)} files, ${String(Math.ceil(bytes / 1024))} kB`,
  );
  return true;
}
