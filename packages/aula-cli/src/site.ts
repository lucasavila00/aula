// The files of a site (ADR 04): `siteFiles` makes the map from each path of a site to its bytes.
// `aula site` writes the map to its output folder; `aula web` serves it (web/server.ts). So the two
// have the same pages, the same site bundle and the same media files, by construction.
//
// The map:
// - `index.html`, `assets/`, `third-party-licenses.md` and `third-party-licenses/`: the web app
//   (packages/aula-player, built into web/site/), with the license texts of the packages that its
//   build inlines and the notices of its wasm and data files (#1603).
//   `index.html` has the site's title (the title of the entry module), and `<base>` with a base
//   path.
// - `<series>/index.html` for each series of a library: the same app page, with the
//   title of the series. The app shows the page of the series there.
// - `<video>/<path>index.html` for each view of each video that its theme leaves on (`VIEWS` of
//   aula-video, the one list of the views and their paths; #904, #1261, #1281): the same app
//   page, with a `<base href>` at the site root (`../`, `../../`, or the `--base` path), the title
//   of the view and the video's Open Graph tags. The app makes its routes from the same list and
//   opens the route of its URL, so each path opens cold on any static host, with no rewrite rule.
//   A view reads the loaded video, as the player does (#1283): the site writes no data file for
//   the view, and an older run's `<video>/article.json` goes with the pages it replaces.
// - `<video>/index.md` for each such video (#1263): all its text as Markdown, and `llms.txt` at
//   the root listing them. The engine writes both (`videoMarkdown`, `llmsTxt`).
// - `bundle-<id>.json`: a `SiteBundleJson` of aula-video: the name of the canonical
//   `WorkspaceBundle` and the path of its entry file, the site's title, the list of its videos (so
//   the page lists them before the engine loads), the thumbnail of each video and the paths of its
//   static media files.
// - `code/`: the files of the `WorkspaceBundle`, split at each `import()` (ADR 16), with their
//   source maps. Each imports the provided packages from the page's build (`assets/<id>/aula.js`).
//   The page imports the entry file only when the build loads a video, and the entry file of the
//   thumbnail of a video alone. In `aula web`, the diagnostics of the code, when it has
//   any. `<id>` is the app build's id (the folder of its entry chunk, `assets/<id>/index.js`):
//   the entry script names the bundle from its own folder, so a new `index.js` never reads a
//   bundle of another build by a fixed name (#1314, as #504), and `index.html` is the only fixed
//   name that pairs them.
// - `media/`: only the files that the code imports for its scenes (clips, pictures and fonts:
//   `import logo from "./logo.svg"`), the inputs of the bundle with an extension of
//   `ASSET_EXTENSIONS`, never `.ts` sources or other files. Each file has one name (#1072), so
//   `media` is a sorted list with no duplicates, and each file is written one time.
// - `aula-assets/<sha256>/<file>`, only with `--copy-assets`: the files of the aula voice and of
//   the voices of `bundle.voices` of `aula.json` (#1560), and the stems of the music beds of the
//   projects (`projectFiles`), from the CLI's asset cache. A voice that a video recommends or
//   uses and that the site does not bundle stops the command.
//
// The page loads the narrator's weight file and the stems from their hosts (#956); with
// `--copy-assets` (#958) and in `aula web`, from the site's `aula-assets/` (`siteHosts`).

import type { LogCapability } from "aula-engine/capability";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import {
  type Either,
  fault,
  type Diagnostic,
  type EngineClient,
  isAssetFile,
  llmsTxt,
  Problems,
  videoMarkdown,
  wrongArgument,
  type TexCapability, type AssetsCapability, type LaziesCapability, engine as engineOf, hasTagger, type PinnedFile, TAGGER_HOSTS } from "aula-engine";
import { type NarrationLanguage, videoRun, type Voice } from "@beff/aula";
import { HOSTS_ID, SITE_ASSETS } from "aula-voice";
import { type BundledVoices, projectFiles, siteVoices } from "aula-music";
import { printErrors } from "@beff/client";
import {
  firstParagraph,
  type Hosts,
  type LoadedWorkspace,
  linkBundle,
  Parsers,
  siteListing,
  type WorkspaceBundle,
  type LocalVideo } from "aula-project";
import {
  escapeHtml,
  markdownHref,
  pageTitle,
  type SiteBundleJson,
  VIDEO_PAGE_MARK,
  seriesHref,
  type ViewName,
  uiStrings,
  viewOf,
  VIEWS,
  viewsOf,
  viewTitle } from "aula-site";

import type { HostedFilesCapability, SourceMapsCapability } from "./capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { nodeTree } from "./bundler.ts";
import { PACKAGE, packageFile, sharedFiles } from "./package.ts";
import { printDiagnostics } from "./problems.ts";
import { resolveRootProjects } from "./workspace-load.ts";

/** The options of `aula site`: absolute folders, the base path (null: none), whether draft
 * videos are included, and whether the site has the hosted files (`--copy-assets`). */
export interface SiteOptions {
  folder: string;
  out: string;
  base: string | null | undefined;
  includeDrafts?: boolean | null | undefined;
  copyAssets?: boolean | null | undefined;
}

/** A path of a site (`index.html`, `media/a/b.png`), to a function that reads its bytes. */
export type SiteFiles = ReadonlyMap<string, () => Promise<Uint8Array>>;

/** The videos of a folder and what its root gives the site, as `resolveRootProjects` gives
 * them, or the diagnostics of its code. */
export type Resolved = Either<
  Diagnostic[],
  Pick<LoadedWorkspace, "root" | "title" | "description" | "series"> & {
    projects: LocalVideo[];
    bundle: WorkspaceBundle;
    inputs: readonly string[];
    bundled: BundledVoices;
    /** The `language` of the root's `aula.json`. */
    language: NarrationLanguage;
  }
>;

/** How `siteFiles` makes a site: its base path (null: none), where the page loads the hosted files
 * (`site`: from the site's `aula-assets/`), and whether the site has copies of them
 * (`--copy-assets`). */
export interface SiteFilesOptions {
  base: string | null | undefined;
  hosts: "public" | "site";
  copyAssets: boolean;
}

/** The folder of the built page. */
const PAGE = new URL("web/site/", PACKAGE);
const PAGE_FOLDER = fileURLToPath(PAGE);

/** What the command writes in the output folder, and what older versions wrote there (`tree`,
 * `tree.json`, `music/`, the weight files `aula-voice-<hash>.avw` and the site bundle at its
 * fixed name, `bundle.json`, before #1314): it removes them before writing the new site. A site
 * bundle at its build name (`bundle-<id>.json`) goes with the loop of `site` over the folder. */
const WRITTEN = [
  "index.html",
  "isolation.js",
  "third-party-licenses.md",
  "third-party-licenses",
  "assets",
  "bundle.json",
  "code",
  "llms.txt",
  "media",
  "aula-assets",
  "music",
  "tree",
  "tree.json",
];

const WEIGHT_FILE = /^aula-voice(-[0-9a-f]+)?\.avw$/;

/** The name of a site bundle at the site root: `bundle-<id>.json`, `<id>` the app build's id
 * (8 hex digits, `buildFolder` of aula-player's vite.ts). */
const BUNDLE_FILE = /^bundle-[0-9a-f]+\.json$/;

/** The folder of the files of the bundle in a site. */
const CODE = "code/";

/** The id of the build of the page whose files are `page` (the built page, as `pageFiles` lists
 * it), from its entry chunk (`assets/<id>/index.js`): the site bundle is `bundle-<id>.json`, the
 * name the entry script makes from its own folder (#1314). */
function buildId(page: readonly { file: string }[]): string {
  const entry = page.find((one) => /^assets\/[^/]+\/index\.js$/.test(one.file));
  if (entry == null) {
    return fault("the site page has no entry chunk", "run `pnpm --filter aula-player build`");
  }
  const id = entry.file.split("/")[1];
  if (id == null || id === "") return fault("the site page has no entry chunk");
  return id;
}

/** `html` with the title `title` and, with a base path, `<base href>`. */
function setTitle(html: string, title: string, base: string | null | undefined): string {
  const titled = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  if (base == null) return titled;
  return titled.replace("<head>", () => `<head>\n    <base href="${escapeHtml(base)}" />`);
}

/** `index.html` of the page, with the site's title (`pageTitle`, as the app sets it for the list)
 * and, with a base path, `<base href>`. */
export const pageHtml = (html: string, siteTitle: string, base: string | null | undefined): string =>
  setTitle(html, pageTitle(siteTitle, null), base);

/** The element of the page's hosts (`HOSTS_ID`): its JSON is the base URL of each family of hosted
 * files. */
const HOSTS = new RegExp(`(<script id="${HOSTS_ID}"[^>]*>)([^<]*)(</script>)`);

/** The hosts of the page `html`, parsed (`Parsers.Hosts` of aula-project): the JSON of
 * its element `HOSTS_ID`, written by an earlier build of the page. */
function hostsOf(html: string): Hosts {
  const found = HOSTS.exec(html);
  if (!found) return fault("the site page has no hosts", "run `pnpm --filter aula-player build`");
  const parsed = Parsers.Hosts.safeParse(JSON.parse(found[2] ?? ""));
  if (!parsed.success) return fault(`the hosts of the site page: ${printErrors(parsed.errors)}`);
  return parsed.data;
}

/** The path of the hosted file `file` in the site, from its root: `aula-assets/<sha256>/<file>`.
 * `aula site --copy-assets` writes it there and `aula web` serves it there (#1645). */
export const siteAssetPath = (file: PinnedFile): string => `${SITE_ASSETS}${file.path}`;

/** `html` with each host of the page at `SITE_ASSETS`: the page loads the hosted files from the
 * site (`--copy-assets`, and `aula web`, which serves them from the CLI's asset cache). Each host
 * is relative, so it follows the page's `<base href>`. With `voices` (`--copy-assets`, #1560), the
 * voices that the site bundles: the dialog of the voices lists only these. */
function siteHosts(html: string, voices: readonly Voice[] | null | undefined): string {
  const hosts = hostsOf(html);
  const local = JSON.stringify({
    voice: SITE_ASSETS,
    ...(hosts.voicePt == null ? {} : { voicePt: SITE_ASSETS }),
    ...(hosts.voiceEs == null ? {} : { voiceEs: SITE_ASSETS }),
    music: SITE_ASSETS,
    phonon: SITE_ASSETS,
    ...(hosts.tagger == null ? {} : { tagger: SITE_ASSETS }),
    language: hosts.language,
    ...(voices == null ? {} : { voices }) });
  return html.replace(HOSTS, (_, open: string, _json: string, close: string) => `${open}${local}${close}`);
}

/** `html` in the language `language` of its root (#1459, #1429): `<html lang>`, the language in
 * its hosts element (so the page loads the weights of its language and shows its text in it),
 * and its splash in that language. The splash strings are the catalog's (uiStrings of
 * aula-video, the same entry point as the app's): the English splash the build wrote,
 * each of its strings replaced by the language's own. */
export function pageInLanguage(html: string, language: string): string {
  const lang = html.replace('<html lang="en"', () => `<html lang="${language}"`);
  // The host of the tagger of the language, for a pt-BR or es root only: another page has none
  // (JSON.stringify drops an undefined field).
  const withLanguage = JSON.stringify({
    ...hostsOf(lang),
    tagger: hasTagger(language) ? TAGGER_HOSTS[language] : undefined,
    language });
  const hosted = lang.replace(
    HOSTS,
    (_, open: string, _json: string, close: string) => `${open}${withLanguage}${close}`,
  );
  const english = uiStrings("en").splash;
  const localized = uiStrings(language).splash;
  const localizedApp = uiStrings(language).app;
  const pairs: readonly (readonly [string, string])[] = [
    [uiStrings("en").app.isolationError, localizedApp.isolationError],
    [english.appDidNotLoad, localized.appDidNotLoad],
    [english.needsJavaScript, localized.needsJavaScript],
    [english.loadingAula, localized.loadingAula],
    [`>${english.loadingRow}<`, `>${localized.loadingRow}<`],
    [`>${english.waiting}<`, `>${localized.waiting}<`],
    [`>${english.appRow}<`, `>${localized.appRow}<`],
    [`>${english.engineRow}<`, `>${localized.engineRow}<`],
    [`>${english.videosRow}<`, `>${localized.videosRow}<`],
    [`>${english.voiceRow}<`, `>${localized.voiceRow}<`],
  ];
  return pairs.reduce((page, [from, to]) => page.replaceAll(from, to), hosted);
}

/** The Open Graph tags of a video page: its title and, when it has one, the text of its first
 * paragraph. */
const openGraph = (title: string, description: string | null | undefined): string =>
  [
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    ...(description == null ? [] : [`<meta property="og:description" content="${escapeHtml(description)}" />`]),
  ]
    .map((tag) => `\n    ${tag}`)
    .join("");

/** `<video>/<path>index.html` of the view `view` (the player by default) of a video, on the site with
 * the title `siteTitle`: the title of the view (`viewTitle`, as the app sets it after a click) and
 * the video's Open Graph tags, and a `<base href>` at the site root (`base`, or `../` for each
 * folder of its path with no base path). With `markdown` (the href of its Markdown file, #1263:
 * absolute from `base` when there is one, else relative to this page, whose deployment prefix
 * the build does not know), a `<link rel="alternate">` to it, for an agent that reads the head
 * of the page. */
export function videoHtml(
  html: string,
  siteTitle: string,
  video: { title: string; description: string | null | undefined; markdown?: string | null | undefined },
  base: string | null | undefined,
  view: ViewName,
  labelFor: (view: ViewName) => string,
): string {
  const title = viewTitle(siteTitle, video, view, labelFor(view));
  const alternate =
    video.markdown == null
      ? ""
      : `\n    <link rel="alternate" type="text/markdown" href="${escapeHtml(video.markdown)}" />`;
  return videoPage(setTitle(html, title, base ?? rootOf(view))).replace(
    /<\/title>/,
    () => `</title>${openGraph(title, video.description)}${alternate}`,
  );
}

/** `html` with the mark of a page that plays a video (`VIDEO_PAGE_MARK`) on its root element. */
function videoPage(html: string): string {
  return html.replace(/<html(?=[\s>])/, `<html ${VIDEO_PAGE_MARK}`);
}

/** The path of the page of the view `view` of the video `id`, from the site root. */
const pageOf = (id: string, view: ViewName): string => `${id}/${viewOf(view).path}index.html`;

/** The site root from the page of the view `view` of a video: `../` for each of its folders. */
const rootOf = (view: ViewName): string => "../".repeat(pageOf("video", view).split("/").length - 1);

/** The files under `folder`, as paths from it with `/`: not hidden files, not `node_modules`. */
async function walk(capabilities: Capabilities<FsCapability>, folder: string, from: string): Promise<string[]> {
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

// Markdown (#1263): `<video>/index.md` and `llms.txt`. The text of a chapter that the engine
// cannot read stops it with the diagnostics.

/** The diagnostics of the scripts of `projects` that do not read, in an aula run. */
async function scriptProblems(
  capabilities: Capabilities<AssetsCapability | LaziesCapability | TexCapability>,
  projects: readonly LocalVideo[],
): Promise<Diagnostic[]> {
  await using run = await videoRun(capabilities);
  return projects.flatMap((project) => {
    const script = project.script();
    return script._tag === "Left" ? script.left : [];
  });
}

/** `<video>/index.md` of `project`: all its text as Markdown (`videoMarkdown` of the engine). */
function markdownOf(engine: EngineClient, project: LocalVideo): string {
  const texts = project.texts();
  if (texts._tag === "Left") throw new Problems(texts.left);
  return videoMarkdown(engine, project.title, texts.right, project.notice);
}

/** The files of the page, as paths from its folder, each with the URL to read it from: the npm
 * package ships a file of the page that is the same as another file of the package one time
 * (`packageFile`). */
async function pageFiles(capabilities: Capabilities<FsCapability>): Promise<{ file: string; from: URL }[]> {
  if (!capabilities.fs.existsSync(new URL("index.html", PAGE))) {
    fault("the site page is not built", "run `pnpm --filter aula-player build`");
  }
  const shared = await sharedFiles(capabilities, PACKAGE);
  const own = "web/site/";
  const elsewhere = Object.keys(shared)
    .filter((file) => file.startsWith(own))
    .map((file) => file.slice(own.length));
  return [...(await walk(capabilities, PAGE_FOLDER, "")), ...elsewhere].toSorted().map((file) => ({
    file,
    from: packageFile(shared, own + file, PACKAGE, (specifier) => new URL(import.meta.resolve(specifier))) }));
}

/** A file of a site made of `content`. */
const text = (content: string) => (): Promise<Uint8Array> => Promise.resolve(new TextEncoder().encode(content));

/** The files of the site of `folder` (ADR 04): the page, a page for each video, the site bundle
 * (`bundle-<id>.json`), the media files and, with `copyAssets`, the hosted files. With
 * diagnostics, the site has only the page and the bundle, which carries them. */
export async function siteFiles(
  capabilities: Capabilities<AssetsCapability | FsCapability | HostedFilesCapability | LaziesCapability | TexCapability>,
  folder: string,
  resolved: Resolved,
  options: SiteFilesOptions,
): Promise<SiteFiles> {
  const files = new Map<string, () => Promise<Uint8Array>>();
  const read = (from: string | URL) => () => capabilities.fs.readFile(from);
  const page = await pageFiles(capabilities);
  for (const { file, from } of page) if (file !== "index.html") files.set(file, read(from));
  const index = await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8");
  // The language of the root (#1429, #1459): every video of the root has it, so the first
  // project gives it, and every page is written in it (lang, hosts and splash; for an English
  // root that rewrite is the identity, the template's declared language). A site with errors
  // has no project to read it from: the built page stands as the template declares it.
  const language = resolved._tag === "Right" ? resolved.right.projects[0]?.language : undefined;
  const withLang = language == null ? index : pageInLanguage(index, language);
  // With `--copy-assets`, the voices of the site (#1560): a site with errors has no bundle.
  const bundled = options.copyAssets && resolved._tag === "Right" ? siteVoices(resolved.right.bundled) : null;
  const built = options.hosts === "site" ? siteHosts(withLang, bundled) : withLang;
  // A site with errors has no title: the page shows the errors.
  const title = resolved._tag === "Right" ? resolved.right.title : "aula";
  // The site bundle at the build's name (#1314): the entry script names it from its folder.
  const build = buildId(page);
  const bundleFileName = `bundle-${build}.json`;
  if (resolved._tag === "Left") {
    const json: SiteBundleJson = resolved;
    files.set("index.html", text(pageHtml(built, title, options.base)));
    files.set(bundleFileName, text(JSON.stringify(json)));
    return files;
  }
  const { projects, bundle, inputs } = resolved.right;
  // A voice of a video that the site does not bundle stops the command before any file is made.
  const engine = await engineOf(capabilities);
  const hosted = options.copyAssets ? projectFiles(engine, projects, resolved.right.bundled) : [];
  const tree = nodeTree(capabilities, folder);
  // The imported files of the scenes, by their paths in the bundle: a file of a package out of the
  // folder is `node_modules/<name>/…`. Each file has one name, so the site writes it one time
  // (#1072).
  const media = [...new Set(inputs.filter((input) => isAssetFile(input)))].toSorted();
  // The listing reads the first paragraph of each video: it runs the code of the chapters.
  await using run = await videoRun(capabilities);
  const listing = siteListing(resolved.right, projects);
  // The root of a site whose root is a video plays it.
  const rootPage = pageHtml(built, title, options.base);
  files.set("index.html", text(listing.root === "video" ? videoPage(rootPage) : rootPage));
  // The files of the bundle, each linked to the provided packages of the page's build, by a path
  // from its own folder.
  for (const file of bundle.files) {
    const up = "../".repeat(file.path.split("/").length);
    const player = {
      "@beff/aula": `${up}assets/${build}/aula.js`,
      "@beff/aula-method": `${up}assets/${build}/aula-method.js` };
    files.set(`${CODE}${file.path}`, text(linkBundle(file.code, player)));
    files.set(`${CODE}${file.path}.map`, text(file.map));
  }
  const json: SiteBundleJson = {
    _tag: "Right",
    right: {
      name: bundle.name,
      ...(bundle.includeDrafts == null ? {} : { includeDrafts: bundle.includeDrafts }),
      ...listing,
      code: `${CODE}${bundle.entry}`,
      media } };
  files.set(bundleFileName, text(JSON.stringify(json)));
  // The page of each series of a library: the same app page, with the title of the
  // series, one folder below the root.
  if (listing.root === "library") {
    for (const series of listing.series) {
      files.set(
        `${seriesHref(series.id)}index.html`,
        text(setTitle(built, pageTitle(title, series), options.base ?? "../")),
      );
    }
  }
  for (const project of projects) {
    const description = firstParagraph(project);
    // Each view that its theme leaves on: the same app page at its path.
    const on = viewsOf(project.page);
    for (const view of VIEWS) {
      if (!on.includes(view.name)) continue;
      const video = {
        title: project.title,
        description,
        markdown: !project.page.article
          ? null
          : options.base == null
            ? markdownHref(project.id, { video: project.id, view: view.name })
            : `${options.base}${markdownHref(project.id, null)}` };
      files.set(
        pageOf(project.id, view.name),
        text(
          videoHtml(
            built,
            title,
            video,
            options.base,
            view.name,
            (viewName) => uiStrings(project.language).views[viewName],
          ),
        ),
      );
    }
  }
  // Markdown (#1263), in the same gate as the article: `<video>/index.md` per video, and
  // `llms.txt` at the root when one video has it.
  const withMarkdown = projects.filter((project) => project.page.article);
  for (const project of withMarkdown) {
    files.set(`${project.id}/index.md`, async () => {
      await using opened = await videoRun(capabilities);
      return await text(markdownOf(engine, project))();
    });
  }
  if (withMarkdown.length > 0) {
    const series = listing.series
      .map((one) => ({
        heading: one.title,
        videos: withMarkdown
          .filter((project) => one.videos.some((video) => video.id === project.id))
          .map((project) => ({
            id: project.id,
            title: project.title,
            ...(project.notice == null ? {} : { notice: project.notice }) })) }))
      .filter((one) => one.videos.length > 0);
    // In a library, the videos of each series are under its title; otherwise, one list.
    const sections = listing.root === "library" ? series : [{ videos: series.flatMap((one) => one.videos) }];
    files.set("llms.txt", () => text(llmsTxt(engine, title, sections))());
  }
  // A file of a package out of the folder (`node_modules/<name>/…`) is read where the tree finds
  // the package.
  for (const file of media) files.set(`media/${file}`, read(tree.diskPath(file)));
  // The hosted files of the projects, from the asset cache (`pickBed` runs in the engine).
  for (const file of hosted) {
    files.set(siteAssetPath(file), async () => {
      const [bytes] = await capabilities.hostedFiles([file]);
      return bytes ?? fault(`no bytes of ${file.path}`);
    });
  }
  return files;
}

/** The name of the site bundle that an older run wrote in `out`, or null: its `bundle-<id>.json`
 * (#1314), or its `bundle.json` from before (#1314), which the run also removes. */
async function olderBundle(capabilities: Capabilities<FsCapability>, out: string): Promise<string | null | undefined> {
  if (!capabilities.fs.existsSync(out)) return null;
  if (capabilities.fs.existsSync(path.join(out, "bundle.json"))) return "bundle.json";
  const entries = await capabilities.fs.readdir(out, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile() && BUNDLE_FILE.test(entry.name))
    .map((entry) => entry.name)
    .toSorted();
  return names[0];
}

/** True for a name of an older bundle that is one folder of the output: not empty, no slash, not
 * `.` or `..`. */
const safe = (name: string): boolean => name !== "" && !/[\\/]|^\.\.?$/.test(name);

/** The names of the videos and of the series of the site that an older run wrote in `out` (its
 * site bundle): their pages go before the new run writes its own. An older version wrote the
 * bundle with no `Right`, or with its videos and no series. A bundle that is there but gives no
 * videos is an error naming it, never an empty list. */
async function olderVideos(
  capabilities: Capabilities<FsCapability>,
  out: string,
): Promise<{ videos: string[]; series: string[] }> {
  const bundle = await olderBundle(capabilities, out);
  if (bundle == null) return { videos: [], series: [] };
  const file = path.join(out, bundle);
  const parsed = Parsers.OlderSiteBundle.safeParse(JSON.parse(await capabilities.fs.readFile(file, "utf8")));
  if (!parsed.success) return fault(`${file}: ${printErrors(parsed.errors)}`);
  const data = parsed.data;
  const series = "right" in data && "series" in data.right ? data.right.series : [];
  const videos =
    "right" in data
      ? "series" in data.right
        ? data.right.series.flatMap((one) => one.videos)
        : data.right.videos
      : data.videos;
  return { videos: videos.map((video) => video.id).filter(safe), series: series.map((one) => one.id).filter(safe) };
}

/** Removes the folder `folder` when it is empty: a folder with other files stays. */
async function removeEmpty(capabilities: Capabilities<FsCapability>, folder: string): Promise<void> {
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) return;
  if ((await capabilities.fs.readdir(folder)).length === 0) await capabilities.fs.rm(folder, { recursive: true });
}

/** `inner` from `outer` (`.` for the folder itself), or null when `inner` is not in `outer`:
 * a file named `..x` is in it. The one inside-folder check of `aula site` and `aula web`. */
export function within(outer: string, inner: string): string | null | undefined {
  const relative = path.relative(outer, inner);
  if (relative === "") return ".";
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : relative;
}

/** True when `inner` is `outer` or a file or folder inside it (a file named `..x` is inside). */
export const inside = (outer: string, inner: string): boolean => within(outer, inner) != null;

/** `aula site`: writes the files of the site of the folder (`siteFiles`) into `out`. When a chapter
 * of any video fails, it writes nothing: it prints the diagnostics of every failed chapter on
 * stderr, and the result is false. */
export async function site(
  capabilities: Capabilities<AssetsCapability | FsCapability | HostedFilesCapability | LaziesCapability | LogCapability | SourceMapsCapability | TexCapability>,
  options: SiteOptions,
): Promise<boolean> {
  const { folder, out, base, includeDrafts: includeDraftsValue = false, copyAssets: copyAssetsValue = false } = options;
  const includeDrafts = includeDraftsValue ?? false;
  const copyAssets = copyAssetsValue ?? false;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give the folder of an aula.json");
  }
  if (inside(folder, out) || inside(out, folder)) {
    throw wrongArgument(
      "the output folder and the root folder hold each other",
      "give an output folder that is outside the root folder",
    );
  }
  const resolved = await resolveRootProjects(capabilities, folder, includeDrafts);
  if (resolved.projects.length === 0) return true;
  // A build does not finish with a chapter that fails: no file is written.
  const failed = await scriptProblems(capabilities, resolved.projects);
  if (failed.length > 0) {
    await printDiagnostics(capabilities, folder, failed, (line) => capabilities.log.err(line.trimEnd()));
    return false;
  }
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
  // The video pages of an older run: the videos of its site bundle, and the pages of its series.
  const older = await olderVideos(capabilities, out);
  for (const name of older.series) {
    await capabilities.fs.rm(path.join(out, name, "index.html"), { force: true });
    await removeEmpty(capabilities, path.join(out, name));
  }
  for (const name of older.videos) {
    const videoFolder = path.join(out, name);
    await capabilities.fs.rm(path.join(videoFolder, "index.md"), { force: true });
    // The data file that an older run wrote for the article (#1283: the article reads the loaded
    // video now, and no run writes it).
    await capabilities.fs.rm(path.join(videoFolder, "article.json"), { force: true });
    // The page of each view, then the folders of the views.
    for (const view of VIEWS) {
      await capabilities.fs.rm(path.join(out, ...pageOf(name, view.name).split("/")), { force: true });
    }
    for (const view of VIEWS.toReversed()) await removeEmpty(capabilities, path.join(videoFolder, view.path));
  }
  for (const name of WRITTEN) await capabilities.fs.rm(path.join(out, name), { recursive: true, force: true });
  for (const entry of await capabilities.fs.readdir(out, { withFileTypes: true })) {
    if (entry.isFile() && (WEIGHT_FILE.test(entry.name) || BUNDLE_FILE.test(entry.name))) {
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
