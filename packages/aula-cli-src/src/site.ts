// The files of a site (ADR 04): `siteFiles` makes the map from each path of a site to its bytes.
// `aula site` writes the map to its output folder; `aula web` serves it (web/server.ts). So the two
// have the same pages, the same `bundle.json` and the same media files, by construction.
//
// The map:
// - `index.html` and `assets/`: the web app (packages/aula-web-pages, built into web/site/).
//   `index.html` has the site's title (default: the name of the folder), and `<base>` with a base
//   path.
// - `<video>/index.html` for each video (#904), where `<video>` is the name of the project: the same
//   page, with a `<base href>` at the site root (`../`, or the `--base` path), the video's title
//   and its Open Graph tags. The app opens the video of its URL (aula-app's route.ts).
// - `bundle.json`: a `SiteBundleJson` of @beff/aula-project: the canonical `WorkspaceBundle`, the
//   site's title, the list of its videos (so the page lists them before the engine loads) and the
//   paths of its static media files. In `aula web`, the diagnostics of the code, when it has any.
// - `media/`: only the static media files (clips, pictures and fonts) of the projects and their
//   kits, never `.ts` sources or other files.
// - `aula-assets/<sha256>/<file>`, only with `--copy-assets`: the files of the voices and the stems
//   of the music beds of the projects (`projectFiles`), from the CLI's asset cache.
//
// The page loads the narrator's weight file and the stems from their hosts (#956); with
// `--copy-assets` (#958) and in `aula web`, from the site's `aula-assets/` (`siteHosts`).

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import { type Either, fault } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";
import { HOSTS_ID, projectFiles, SITE_ASSETS } from "@beff/aula-narration";
import { fontFileProblem, loadEngine } from "@beff/aula-core/run";
import { type ProjectModule, type WorkspaceBundle } from "@beff/aula-bundle";
import { packageAssets } from "@beff/aula-bundle/assets";
import type { Voice } from "@beff/aula-core";
import { type LocalProject, pageTitle, type SiteBundleJson, type Video, wrongArgument } from "@beff/aula-project";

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

/** A path of a site (`index.html`, `media/a/b.png`), to a function that reads its bytes. */
export type SiteFiles = ReadonlyMap<string, () => Promise<Uint8Array>>;

/** The projects of a folder, as `resolveRootProjects` gives them, or the diagnostics of its
 * code. */
export type Resolved = Either<
  Diagnostic[],
  { projects: LocalProject[]; bundle: WorkspaceBundle; inputs: readonly string[] }
>;

/** How `siteFiles` makes a site: its title, its base path (null: none), the voice of "Use
 * recommended" (`--voice`), where the page loads the hosted files (`site`: from the site's
 * `aula-assets/`), and whether the site has copies of them (`--copy-assets`). */
export interface SiteFilesOptions {
  title: string;
  base: string | null;
  voice?: Voice | undefined;
  hosts: "public" | "site";
  copyAssets: boolean;
}

/** The folder of the built page. */
const PAGE = new URL("web/site/", PACKAGE);
const PAGE_FOLDER = fileURLToPath(PAGE);

/** The content type of each kind of file of a site, by its extension. A media file is found by its
 * first bytes too (fonts, `fontFileProblem`): it can have another extension. */
const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".json", "application/json"],
  [".wasm", "application/wasm"],
  [".bin", "application/octet-stream"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
  [".mp4", "video/mp4"],
  [".webm", "video/webm"],
  [".wav", "audio/wav"],
  [".mp3", "audio/mpeg"],
  [".ttf", "font/ttf"],
  [".otf", "font/otf"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".avw", "application/octet-stream"],
]);

/** The content type of the file at `file` (a path of a site), or undefined when the table has
 * no type for its extension. */
export const contentType = (file: string): string | undefined =>
  CONTENT_TYPES.get(path.posix.extname(file).toLowerCase());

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

/** `html` with the title `title` and, with a base path, `<base href>`. */
function setTitle(html: string, title: string, base: string | null): string {
  const titled = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  if (base === null) return titled;
  return titled.replace("<head>", () => `<head>\n    <base href="${escapeHtml(base)}" />`);
}

/** `index.html` of the page, with the site's title (`pageTitle`, as the app sets it for the list)
 * and, with a base path, `<base href>`. */
export const pageHtml = (html: string, siteTitle: string, base: string | null): string =>
  setTitle(html, pageTitle(siteTitle, null), base);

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
 * site (`--copy-assets`, and `aula web`, which serves them from the CLI's asset cache). Each host
 * is relative, so it follows the page's `<base href>`. */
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

/** `<video>/index.html` of the page of the site with the title `siteTitle`: the video's title (`pageTitle`,
 * as the app sets it after a click) and Open Graph tags, and a `<base href>` at the site root
 * (`base`, or `../` with no base path). */
export function videoHtml(
  html: string,
  siteTitle: string,
  video: { title: string; description: string | null },
  base: string | null,
): string {
  const title = pageTitle(siteTitle, video);
  return setTitle(html, title, base ?? "../").replace(
    /<\/title>/,
    () => `</title>${openGraph(title, video.description)}`,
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

/** The `videos` list of `bundle.json` from loaded projects (drafts already filtered). */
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

/** A file of a site made of `content`. */
const text = (content: string) => (): Promise<Uint8Array> => Promise.resolve(new TextEncoder().encode(content));

/** The files of the site of `folder` (ADR 04): the page, a page for each video, `bundle.json`,
 * the media files and, with `copyAssets`, the hosted files. With diagnostics, the site has only the
 * page and `bundle.json`, which carries them. */
export async function siteFiles(
  capabilities: Capabilities<FsCapability | HostedFilesCapability>,
  folder: string,
  resolved: Resolved,
  options: SiteFilesOptions,
): Promise<SiteFiles> {
  const files = new Map<string, () => Promise<Uint8Array>>();
  const read = (from: string | URL) => () => capabilities.fs.readFile(from);
  const page = await pageFiles(capabilities);
  for (const { file, from } of page) if (file !== "index.html") files.set(file, read(from));
  const index = await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8");
  const built = withVoice(options.hosts === "site" ? siteHosts(index) : index, options.voice);
  files.set("index.html", text(pageHtml(built, options.title, options.base)));
  if (resolved._tag === "Left") {
    const json: SiteBundleJson = resolved;
    files.set("bundle.json", text(JSON.stringify(json)));
    return files;
  }
  const { projects, bundle, inputs } = resolved.right;
  const tree = nodeTree(capabilities, folder);
  const projectFolders = bundle.projects
    .map(({ module }) => path.posix.dirname(module))
    .map((f) => (f === "." ? "" : f));
  const kits = await packageAssets(tree, inputs, projectFolders);
  const media = [...(await mediaFiles(capabilities, folder, bundle.projects)), ...kits.flatMap((k) => k.files)];
  const json: SiteBundleJson = {
    _tag: "Right",
    right: { ...bundle, title: options.title, videos: videosOf(projects), media },
  };
  files.set("bundle.json", text(JSON.stringify(json)));
  for (const project of projects) {
    const html = videoHtml(
      built,
      options.title,
      { title: project.title, description: firstParagraph(project) },
      options.base,
    );
    files.set(`${project.name}/index.html`, text(html));
  }
  // A file of a package (`node_modules/<name>/…`) is read where the tree finds the package.
  for (const file of media) files.set(`media/${file}`, read(tree.diskPath(file) ?? path.join(folder, file)));
  if (options.copyAssets) {
    // The hosted files of the projects, from the asset cache (`pickBed` runs in the engine).
    await loadEngine();
    for (const file of projectFiles(projects, options.voice)) {
      files.set(`${SITE_ASSETS}${file.path}`, async () => {
        const [bytes] = await capabilities.hostedFiles([file]);
        return bytes ?? fault(`no bytes of ${file.path}`);
      });
    }
  }
  return files;
}

/** The names of the videos of the site that an older run wrote in `out` (its `bundle.json`): their
 * pages go before the new run writes its own. An older version wrote the bundle with no `Right`. */
async function olderVideos(capabilities: Capabilities<FsCapability>, out: string): Promise<string[]> {
  const file = path.join(out, "bundle.json");
  if (!capabilities.fs.existsSync(file)) return [];
  const parsed: { videos?: Video[]; right?: { videos?: Video[] } } = JSON.parse(
    await capabilities.fs.readFile(file, "utf8"),
  );
  return (parsed.right?.videos ?? parsed.videos ?? [])
    .map((video) => video.name)
    .filter((name) => name !== "" && !/[\\/]|^\.\.?$/.test(name));
}

const inside = (outer: string, inner: string): boolean => {
  const relative = path.relative(outer, inner);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

/** `aula site`: writes the files of the site of the folder (`siteFiles`) into `out`. */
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
  const resolved = await resolveRootProjects(capabilities, folder, includeDrafts);
  if (resolved.projects.length === 0) return true;
  const files = await siteFiles(
    capabilities,
    folder,
    { _tag: "Right", right: resolved },
    { title, base, voice, hosts: copyAssets ? "site" : "public", copyAssets },
  );
  // The bytes of each file, before the old site goes: a file that cannot be read stops the command
  // with the old site in place.
  const written = await Promise.all([...files].map(async ([file, bytes]) => ({ file, bytes: await bytes() })));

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
  let bytes = 0;
  for (const { file, bytes: data } of written) {
    const to = path.join(out, ...file.split("/"));
    await capabilities.fs.mkdir(path.dirname(to), { recursive: true });
    await capabilities.fs.writeFile(to, data);
    bytes += data.length;
  }
  const copied = [...files.keys()].filter((file) => file.startsWith("media/") || file.startsWith(SITE_ASSETS));
  capabilities.log.out(
    `${out}: ${String(resolved.bundle.projects.length)} projects, ${String(copied.length)} files, ${String(Math.ceil(bytes / 1024))} kB`,
  );
  return true;
}
