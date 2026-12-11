// The files of a site (ADR 04): `siteFiles` makes the map from each path of a site to its bytes.
// `aula site` writes the map to its output folder; `aula web` serves it (web/server.ts). So the two
// have the same pages, the same `bundle.json` and the same media files, by construction.
//
// The map:
// - `index.html` and `assets/`: the web app (packages/aula-web-pages, built into web/site/).
//   `index.html` has the site's title (the title of the root `index.ts`), and `<base>` with a base
//   path.
// - `<video>/index.html` for each video (#904), where `<video>` is the id of the video: the same
//   page, with a `<base href>` at the site root (`../`, or the `--base` path), the video's title
//   and its Open Graph tags. The app opens the video of its URL (aula-app's route.ts).
// - `<video>/article/index.html` for each video whose theme has `page.article` (#1261): the
//   article, a static page with the style sheet of the app (`staticViewPage` of @beff/aula-video).
// - `<video>/index.md` for each such video (#1263): all its text as Markdown, and `llms.txt` at
//   the root listing them. Both are pure functions of @beff/aula-video (markdown.ts).
// - `<video>/slides/c<n>p<m>.png` for each paragraph of each such video whose theme has
//   `page.slides` (#1265): the still of the last frame of the paragraph, drawn on the narrator's
//   clock with the render task of `aula preview`, made lazily behind the file entries and cached
//   per video, so the article text is there before any still is drawn.
// - `bundle.json`: a `SiteBundleJson` of @beff/aula-video: the canonical `WorkspaceBundle`, the
//   site's title, the list of its videos (so the page lists them before the engine loads) and the
//   paths of its static media files. In `aula web`, the diagnostics of the code, when it has any.
// - `media/`: only the files that the code imports for its scenes (clips, pictures and fonts:
//   `import logo from "./logo.svg"`), the inputs of the bundle with an extension of
//   `ASSET_EXTENSIONS`, never `.ts` sources or other files. Each file has one name (#1072), so
//   `media` is a sorted list with no duplicates, and each file is written one time.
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
import { isAssetFile } from "@beff/aula-core/asset";
import { loadEngine } from "@beff/aula-core/run";
import type { WorkspaceBundle } from "@beff/aula-bundle";
import {
  articleHtml,
  clock,
  escapeHtml,
  listedVideo,
  llmsTxt,
  type LocalVideo,
  markdownHref,
  pageTitle,
  paragraphStillFrames,
  picturePages,
  type PicturePage,
  Problems,
  type SiteBundleJson,
  staticViewPage,
  type Video,
  videoMarkdown,
  wrongArgument,
} from "@beff/aula-video";

import type {
  EnvCapability,
  FsCapability,
  HostedFilesCapability,
  LogCapability,
  NarratorCapability,
  RenderCapability,
} from "./capabilities.ts";
import { nodeTree } from "./bundler.ts";
import { PACKAGE, packageFile, sharedFiles } from "./package.ts";
import { tempFolder } from "./temp.ts";
import { resolveRootProjects } from "./workspace-load.ts";

/** The options of `aula site`: absolute folders, the base path (null: none), whether draft
 * videos are included, and whether the site has the hosted files (`--copy-assets`). */
export interface SiteOptions {
  folder: string;
  out: string;
  base: string | null;
  includeDrafts?: boolean;
  copyAssets?: boolean;
}

/** A path of a site (`index.html`, `media/a/b.png`), to a function that reads its bytes. */
export type SiteFiles = ReadonlyMap<string, () => Promise<Uint8Array>>;

/** The videos of a folder and its title, as `resolveRootProjects` gives them, or the diagnostics
 * of its code. */
export type Resolved = Either<
  Diagnostic[],
  { title: string; projects: LocalVideo[]; bundle: WorkspaceBundle; inputs: readonly string[] }
>;

/** How `siteFiles` makes a site: its base path (null: none), where the page loads the hosted files
 * (`site`: from the site's `aula-assets/`), and whether the site has copies of them
 * (`--copy-assets`). */
export interface SiteFilesOptions {
  base: string | null;
  hosts: "public" | "site";
  copyAssets: boolean;
}

/** The folder of the built page. */
const PAGE = new URL("web/site/", PACKAGE);
const PAGE_FOLDER = fileURLToPath(PAGE);

/** The content type of the file at `file` (a path of a site), from @beff/aula-video: the one
 * extension table of the site and the web app. */
export { contentType } from "@beff/aula-video";

/** What the command writes in the output folder, and what older versions wrote there (`tree`,
 * `tree.json`, `music/` and the weight files `aula-voice-<hash>.avw`): it removes them before
 * writing the new site. */
const WRITTEN = [
  "index.html",
  "isolation.js",
  "assets",
  "bundle.json",
  "llms.txt",
  "media",
  "aula-assets",
  "music",
  "tree",
  "tree.json",
];

const WEIGHT_FILE = /^aula-voice(-[0-9a-f]+)?\.avw$/;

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
 * (`base`, or `../` with no base path). With `markdown` (the href of its Markdown file, #1263), a
 * `<link rel="alternate">` to it, for an agent that reads the head of the page. */
export function videoHtml(
  html: string,
  siteTitle: string,
  video: { title: string; description: string | null; markdown?: string | null },
  base: string | null,
): string {
  const title = pageTitle(siteTitle, video);
  const alternate =
    video.markdown === undefined || video.markdown === null
      ? ""
      : `\n    <link rel="alternate" type="text/markdown" href="${escapeHtml(video.markdown)}" />`;
  return setTitle(html, title, base ?? "../").replace(
    /<\/title>/,
    () => `</title>${openGraph(title, video.description)}${alternate}`,
  );
}

/** The text of the first paragraph of `project`, or null when it has none. */
function firstParagraph(project: LocalVideo): string | null {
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

/** The style sheets of the page `html`: the `href` of each, from the site root. */
const stylesOf = (html: string): string[] =>
  [...html.matchAll(/<link rel="stylesheet"[^>]* href="([^"]+)"/g)].flatMap(([, href]) =>
    href === undefined ? [] : [href],
  );

/** `<video>/article/index.html` of the video at `index` of `projects` (#1261) of the site with
 * the title `siteTitle`, with the base path `base` (null: `../../`). The text of a chapter that the engine cannot read stops it with the
 * diagnostics. */
function articlePage(
  html: string,
  siteTitle: string,
  projects: readonly LocalVideo[],
  index: number,
  base: string | null,
): string {
  const project = projects[index];
  if (project === undefined) return fault(`no video ${String(index)}`);
  const texts = project.texts();
  if (texts._tag === "Left") throw new Problems(texts.left);
  return staticViewPage({
    videos: projects.map(listedVideo),
    index,
    view: "article",
    site: siteTitle,
    chapters: project.titles,
    mode: project.mode,
    page: project.page,
    styles: stylesOf(html),
    base: base ?? "../../",
    content: articleHtml(
      project.title,
      texts.right,
      project.page.slides ? `${encodeURIComponent(project.id)}/slides` : null,
    ),
  });
}

// Markdown (#1263): `<video>/index.md` and `llms.txt`. Kept in this section of its own, apart
// from the article above; the text of a chapter that the engine cannot read stops it with the
// diagnostics, as the article does.

/** `<video>/index.md` of `project`: all its text as Markdown (`videoMarkdown` of @beff/aula-video). */
function markdownOf(project: LocalVideo): string {
  const texts = project.texts();
  if (texts._tag === "Left") throw new Problems(texts.left);
  return videoMarkdown(project.title, texts.right);
/** The capabilities that draw the stills of a video: the files, the work folder, the narrator's
 * clock and the renderer. */
type StillsCapabilities = Capabilities<EnvCapability | FsCapability | NarratorCapability | RenderCapability>;

/** The paths of the stills of `project` in a site: one per paragraph (`<video>/slides/c<n>p<m>.png`,
 * the files the slides page of #1262 will use). Empty when a text of the video cannot be read: the
 * article page then stops with its diagnostics, as before. */
function stillPaths(project: LocalVideo): string[] {
  const texts = project.texts();
  if (texts._tag === "Left") return [];
  return texts.right.flatMap((chapter, at) =>
    chapter.paragraphs.map((_, p) => `${project.id}/slides/c${String(at + 1)}p${String(p + 1)}.png`),
  );
}

/** The stills of `project`, by their paths in a site (#1265): each chapter drawn one time on the
 * narrator's clock (`clock`, as `aula preview` times it, with no audio), its scene written to a
 * work folder, and the last frame of each paragraph (`paragraphStillFrames`) drawn by the render
 * task through the worker pool, the chapters in parallel. A chapter that cannot be drawn stops
 * it with its diagnostics. */
async function articleStills(
  capabilities: StillsCapabilities,
  project: LocalVideo,
): Promise<ReadonlyMap<string, Uint8Array>> {
  const texts = project.texts();
  if (texts._tag === "Left") throw new Problems(texts.left);
  const script = project.script();
  if (script._tag === "Left") throw new Problems(script.left);
  const files = await capabilities.narrator.files(project.narrator);
  if (files._tag === "Left") {
    fault(
      `cannot download the voice ${project.narrator}: ${files.left.url}: ${files.left.reason}`,
      "run the command again; if it fails again, report it",
    );
  }
  const narrations = await clock(capabilities.narrator.of(project.narrator), script.right.script, null, project.names);
  const drawn = new Map<string, Uint8Array>();
  await using work = await tempFolder(capabilities, path.join(capabilities.env.temp, "aula-"));
  const jobs: { scene: string; page: PicturePage }[] = [];
  for (const [at, chapter] of texts.right.entries()) {
    // A chapter with no paragraph gives no still: it is not drawn.
    if (chapter.paragraphs.length === 0) continue;
    const scene = path.join(work.path, `${project.id}-c${String(at + 1)}.scene`);
    const run = project.render(at + 1, narrations.get(at + 1) ?? fault(`no narration of chapter ${String(at + 1)}`));
    if (run._tag === "Left") throw new Problems(run.left);
    await capabilities.fs.writeFile(scene, run.right.scene);
    const frames = paragraphStillFrames(run.right.narration, chapter, run.right.frames, run.right.moves);
    const tiles = frames.map(({ cue, frame }) => ({ name: `c${String(at + 1)}p${String(cue)}`, frame }));
    for (const page of picturePages([{ folder: `c${String(at + 1)}`, cols: 3, rows: 3, tiles }])) {
      jobs.push({ scene, page });
    }
  }
  await Promise.all(
    jobs.map(async ({ scene, page }) => {
      await capabilities.render.pictures({ scene, out: work.path, page });
      for (const tile of page.tiles) {
        const at = `${project.id}/slides/${tile.name}.png`;
        drawn.set(at, await capabilities.fs.readFile(path.join(work.path, page.folder, `${tile.name}.png`)));
      }
    }),
  );
  return drawn;
}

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
  capabilities: Capabilities<
    EnvCapability | FsCapability | HostedFilesCapability | NarratorCapability | RenderCapability
  >,
  folder: string,
  resolved: Resolved,
  options: SiteFilesOptions,
): Promise<SiteFiles> {
  const files = new Map<string, () => Promise<Uint8Array>>();
  const read = (from: string | URL) => () => capabilities.fs.readFile(from);
  const page = await pageFiles(capabilities);
  for (const { file, from } of page) if (file !== "index.html") files.set(file, read(from));
  const index = await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8");
  const built = options.hosts === "site" ? siteHosts(index) : index;
  // A site with errors has no title: the page shows the errors.
  const title = resolved._tag === "Right" ? resolved.right.title : "aula";
  files.set("index.html", text(pageHtml(built, title, options.base)));
  if (resolved._tag === "Left") {
    const json: SiteBundleJson = resolved;
    files.set("bundle.json", text(JSON.stringify(json)));
    return files;
  }
  const { projects, bundle, inputs } = resolved.right;
  const tree = nodeTree(capabilities, folder);
  // The imported files of the scenes, by their paths in the bundle: a file of a package out of the
  // folder is `node_modules/<name>/…`. Each file has one name, so the site writes it one time
  // (#1072).
  const media = [...new Set(inputs.filter((input) => isAssetFile(input)))].toSorted();
  const json: SiteBundleJson = {
    _tag: "Right",
    right: { ...bundle, title, videos: projects.map(listedVideo), media },
  };
  files.set("bundle.json", text(JSON.stringify(json)));
  for (const project of projects) {
    const html = videoHtml(
      built,
      title,
      {
        title: project.title,
        description: firstParagraph(project),
        markdown: project.page.article ? markdownHref(project.id) : null,
      },
      options.base,
    );
    files.set(`${project.id}/index.html`, text(html));
  }
  for (const [at, project] of projects.entries()) {
    if (!project.page.article) continue;
    files.set(`${project.id}/article/index.html`, () => text(articlePage(built, title, projects, at, options.base))());
    if (!project.page.slides) continue;
    // The stills of the article (#1265): made one time per video, at the first request for one of
    // them (`aula web` shows the article text at once, and draws only when a still is asked for).
    let stills: Promise<ReadonlyMap<string, Uint8Array>> | undefined;
    const load = (): Promise<ReadonlyMap<string, Uint8Array>> => (stills ??= articleStills(capabilities, project));
    for (const still of stillPaths(project)) {
      files.set(still, async () => (await load()).get(still) ?? fault(`no still of ${project.id} at ${still}`));
    }
  }
  // Markdown (#1263), in the same gate as the article: `<video>/index.md` per video, and
  // `llms.txt` at the root when one video has it.
  const withMarkdown = projects.filter((project) => project.page.article);
  for (const project of withMarkdown) {
    files.set(`${project.id}/index.md`, () => text(markdownOf(project))());
  }
  if (withMarkdown.length > 0) files.set("llms.txt", text(llmsTxt(title, withMarkdown)));
  // A file of a package out of the folder (`node_modules/<name>/…`) is read where the tree finds
  // the package.
  for (const file of media) files.set(`media/${file}`, read(tree.diskPath(file)));
  if (options.copyAssets) {
    // The hosted files of the projects, from the asset cache (`pickBed` runs in the engine).
    await loadEngine();
    for (const file of projectFiles(projects)) {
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
    .map((video) => video.id)
    .filter((name) => name !== "" && !/[\\/]|^\.\.?$/.test(name));
}

/** Removes the folder `folder` when it is empty: a folder with other files stays. */
async function removeEmpty(capabilities: Capabilities<FsCapability>, folder: string): Promise<void> {
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) return;
  if ((await capabilities.fs.readdir(folder)).length === 0) await capabilities.fs.rm(folder, { recursive: true });
}

/** `inner` from `outer` (`.` for the folder itself), or null when `inner` is not in `outer`:
 * a file named `..x` is in it. The one inside-folder check of `aula site` and `aula web`. */
export function within(outer: string, inner: string): string | null {
  const relative = path.relative(outer, inner);
  if (relative === "") return ".";
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : relative;
}

/** True when `inner` is `outer` or a file or folder inside it (a file named `..x` is inside). */
export const inside = (outer: string, inner: string): boolean => within(outer, inner) !== null;

/** `aula site`: writes the files of the site of the folder (`siteFiles`) into `out`. */
export async function site(
  capabilities: Capabilities<
    EnvCapability | FsCapability | HostedFilesCapability | LogCapability | NarratorCapability | RenderCapability
  >,
  options: SiteOptions,
): Promise<boolean> {
  const { folder, out, base, includeDrafts = false, copyAssets = false } = options;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give the folder of an index.ts");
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
    { base, hosts: copyAssets ? "site" : "public", copyAssets },
  );
  // The bytes of each file, before the old site goes: a file that cannot be read stops the command
  // with the old site in place.
  const written = await Promise.all([...files].map(async ([file, bytes]) => ({ file, bytes: await bytes() })));

  await capabilities.fs.mkdir(out, { recursive: true });
  // The video pages of an older run: the videos of its `bundle.json`.
  for (const name of await olderVideos(capabilities, out)) {
    const older = path.join(out, name);
    await capabilities.fs.rm(path.join(older, "index.html"), { force: true });
    await capabilities.fs.rm(path.join(older, "index.md"), { force: true });
    await capabilities.fs.rm(path.join(older, "article", "index.html"), { force: true });
    await capabilities.fs.rm(path.join(older, "slides"), { recursive: true, force: true });
    await removeEmpty(capabilities, path.join(older, "article"));
    await removeEmpty(capabilities, older);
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
    `${out}: ${String(resolved.projects.length)} videos, ${String(copied.length)} files, ${String(Math.ceil(bytes / 1024))} kB`,
  );
  return true;
}
