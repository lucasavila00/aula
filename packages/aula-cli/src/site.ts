// The files of a site (ADR 04): `siteFiles` makes the map from each path of a site to its media type
// and its bytes. `aula site` writes the map to its output folder; `aula web` serves it
// (web/server.ts). So the two have the same pages, the same site bundle and the same media files,
// by construction.
//
// The engine makes the list (`site-files` of its `site` interface, crates/aula-site): every path
// of the site, its media type, the HTML of each page (its title, its head, its language and its
// splash, in the language of the root) and which hosted files the site has. This file reads the
// built page and what the root gives, calls the engine once, and reads the bytes of each file of
// the list:
// - a page: its HTML, from the engine;
// - a copy: a file of the web app (packages/aula-player, built into web/site/, with the license
//   texts of the packages that its build inlines and the notices of its wasm and data files), or
//   an imported file of a scene (`media/`: clips, pictures and fonts, `import logo from
//   "./logo.svg"`, the inputs of the bundle with an extension of `ASSET_EXTENSIONS`);
// - a hosted file (`aula-assets/<sha256>/<file>`, only with `--copy-assets` and in `aula web`):
//   the files of the voices of the site, of the tagger of the language and the stems of the music
//   beds, from the CLI's asset cache;
// - a file of the bundle: the site bundle (`bundle-<build id>.json`, a `SiteBundleJson` of
//   aula-site: the workspace, its listing, its media files and every path of the site), a file of
//   the code of the `WorkspaceBundle` (split at each `import()`, ADR 16, linked to the packages
//   that the page's build provides) and its source map, the Markdown file of a video and
//   `llms.txt` (`videoMarkdown` and `llmsTxt` of the engine).
// A site with diagnostics (`aula web`) has the page and a site bundle that carries them.

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import {
  type BundleFile,
  type Either,
  fault,
  type Diagnostic,
  type EngineClient,
  isAssetFile,
  llmsTxt,
  type PageVideo,
  planned,
  Problems,
  type SiteContent,
  type SiteFile as EngineSiteFile,
  type SiteFilesOptions as EngineSiteFilesOptions,
  videoMarkdown,
  wrongArgument,
  type AssetsCapability,
  getEngineMemoized,
  hasTagger,
  type RunStorageCapability,
  TAGGER_FILES,
  type TexCapability,
} from "aula-engine";
import {
  DEFAULT_NARRATION_LANGUAGE,
  isNarrationLanguage,
  NARRATION_LANGUAGES,
  type NarrationLanguage,
  videoRun,
  type Voice,
  voices,
} from "@beff/aula";
import { voiceFiles } from "aula-voice";
import { pickBed } from "aula-music";
import { printErrors } from "@beff/client";
import {
  firstParagraph,
  type LoadedWorkspace,
  linkBundle,
  Parsers,
  siteListing,
  type WorkspaceBundle,
  type LocalVideo,
} from "aula-project";
import { type Listing, type SiteBundleJson, uiStrings, viewOf, VIEWS, viewsOf } from "aula-site";

import type { HostedFilesCapability, SourceMapsCapability } from "./capabilities.ts";
import type { LogCapability } from "aula-engine/capability";
import type { FsCapability } from "aula-voice/node";
import { nodeTree } from "./bundler.ts";
import { PACKAGE, packageFile, sharedFiles } from "./package.ts";
import { printDiagnostics } from "./problems.ts";
import { resolveRootProjects } from "./workspace-load.ts";

/** The options of `aula site`: absolute folders, the base path (null: none), whether draft
 * videos are included, and whether the site has the hosted files (`--copy-assets`). */
export interface SiteArguments {
  folder: string;
  out: string;
  base: string | null | undefined;
  includeDrafts?: boolean | null | undefined;
  copyAssets?: boolean | null | undefined;
}

/** A file of a site: its media type, and a function that reads its bytes. */
interface SiteFileBytes {
  contentType: string;
  read: () => Promise<Uint8Array>;
}

/** The files of a site (`siteFiles`) by path (`index.html`, `media/a/b.png`), and how many of them
 * are copies: its media files and its hosted files. */
export interface Site {
  files: ReadonlyMap<string, SiteFileBytes>;
  copied: number;
}

/** The videos of a folder and what its root gives the site, as `resolveRootProjects` gives
 * them, or the diagnostics of its code. */
export type Resolved = Either<
  Diagnostic[],
  Pick<LoadedWorkspace, "root" | "title" | "description" | "series"> & {
    projects: LocalVideo[];
    bundle: WorkspaceBundle;
    inputs: readonly string[];
    bundled: "all" | readonly Voice[];
    /** The `language` of the root's `aula.json`. */
    language: NarrationLanguage;
  }
>;

/** How `siteFiles` makes a site: its base path (null: none), where the page loads the hosted files
 * (`site`: from the site's copies at `aula-assets/`), and whether the site bundles only the voices
 * of `bundle.voices` (`--copy-assets`). */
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

/** The diagnostics of the scripts of `projects` that do not read, in an aula run. */
async function scriptProblems(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | TexCapability>,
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
async function pageFiles(capabilities: Capabilities<FsCapability>): Promise<Map<string, URL>> {
  if (!capabilities.fs.existsSync(new URL("index.html", PAGE))) {
    fault("the site page is not built", "run `pnpm --filter aula-player build`");
  }
  const shared = await sharedFiles(capabilities, PACKAGE);
  const own = "web/site/";
  const elsewhere = Object.keys(shared)
    .filter((file) => file.startsWith(own))
    .map((file) => file.slice(own.length));
  const files = [...(await walk(capabilities, PAGE_FOLDER, "")), ...elsewhere].toSorted();
  return new Map(
    files.map((file) => [
      file,
      packageFile(shared, own + file, PACKAGE, (specifier) => new URL(import.meta.resolve(specifier))),
    ]),
  );
}

/** The splash strings of the page in `language`: the splash of its UI strings, and the message of
 * a page that is not cross-origin isolated. */
function splashStrings(language: string): [string, string][] {
  const strings = uiStrings(language);
  const splash: [string, string][] = Object.entries(strings.splash).flatMap(([key, text]) =>
    typeof text === "string" ? [[key, text]] : [],
  );
  return [...splash, ["isolationError", strings.app.isolationError]];
}

/** Every voice with its files in each language, the aula voice first, and the files of the tagger
 * of each language that has one: the engine picks the files of a site from them. */
const HOSTED = {
  voices: voices.map((voice) => ({
    id: voice,
    files: Object.keys(NARRATION_LANGUAGES)
      .filter(isNarrationLanguage)
      .map((language) => ({ language, files: [...voiceFiles(voice, language)] })),
  })),
  taggers: Object.keys(TAGGER_FILES)
    .filter(hasTagger)
    .map((language) => ({ language, files: Object.values(TAGGER_FILES[language]) })),
};

/** What a site with diagnostics has: the page in the default language, with no video. */
const NO_VIDEOS = { title: "aula", series: [], media: [], videoRoot: false };

/** A file of a site made of `content`. */
const text = (content: string) => (): Promise<Uint8Array> => Promise.resolve(new TextEncoder().encode(content));

/** The files of the site of `folder` (ADR 04), as the engine lists them (`site-files`): the page, a
 * page for each video, the site bundle (`bundle-<id>.json`), the code, the media files and, with
 * the hosted files in the site (`hosts: "site"`), their copies. With diagnostics, the site has
 * only the page and the bundle, which carries them. */
export async function siteFiles(
  capabilities: Capabilities<
    AssetsCapability | FsCapability | HostedFilesCapability | RunStorageCapability | TexCapability
  >,
  folder: string,
  resolved: Resolved,
  options: SiteFilesOptions,
): Promise<Site> {
  const page = await pageFiles(capabilities);
  const index = await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8");
  const engine = await getEngineMemoized(capabilities);
  const common = {
    ...HOSTED,
    ...(options.base == null ? {} : { base: options.base }),
    localAssets: options.hosts === "site",
  };
  const list = (videos: PageVideo[], given: Omit<EngineSiteFilesOptions, keyof typeof common>) =>
    planned(engine, () => engine.site.siteFiles(videos, index, [...page.keys()], { ...common, ...given }));
  if (resolved._tag === "Left") {
    const language = DEFAULT_NARRATION_LANGUAGE;
    const listed = list([], { ...NO_VIDEOS, language, splash: splashStrings(language) });
    return filesOf(capabilities, listed, page, {
      root: (file) => fault(`a site with diagnostics has no file ${file}`),
      bundle: (file) => (file.tag === "site-bundle" ? JSON.stringify(resolved) : fault(`no ${file.tag}`)),
    });
  }
  const { projects, bundle, inputs, language, title, bundled } = resolved.right;
  const tree = nodeTree(capabilities, folder);
  // The imported files of the scenes, by their paths in the bundle: a file of a package out of the
  // folder is `node_modules/<name>/…`. Each file has one name, so the site writes it one time
  // (#1072).
  const media = [...new Set(inputs.filter((input) => isAssetFile(input)))].toSorted();
  // The listing and the description of each page read the first paragraph of each video: they
  // run the code of the chapters.
  await using run = await videoRun(capabilities);
  const listing = siteListing(resolved.right, projects);
  const listed = list(
    projects.map((project) => {
      const views = viewsOf(project.page);
      const description = firstParagraph(project);
      return {
        video: { id: project.id, views: views.map((view) => viewOf(view).path), markdown: project.page.article },
        title: project.title,
        ...(description == null ? {} : { description }),
        labels: views.map((view) => uiStrings(project.language).views[view]),
        language: project.language,
        voice: project.voice,
        narrator: project.narrator,
        stems: project.music === false ? [] : pickBed(engine, project.music.track, project.music.seed),
      };
    }),
    {
      title,
      language,
      splash: splashStrings(language),
      videoRoot: listing.root === "video",
      // The pages of the series of a library only.
      series: listing.root === "library" ? listing.series.map(({ id, title: name }) => ({ id, title: name })) : [],
      code: { entry: bundle.entry, files: bundle.files.map((file) => file.path) },
      media,
      // With `--copy-assets`, the voices of `bundle.voices`: a voice of a video that the site does
      // not bundle stops the command before any file is made.
      ...(options.copyAssets ? { bundled: bundled === "all" ? [...voices] : [...bundled] } : {}),
    },
  );
  const code = new Map(bundle.files.map((file) => [file.path, file]));
  const codeOf = (file: string) => code.get(file) ?? fault(`no file ${file} in the bundle`);
  const project = new Map(projects.map((one) => [one.id, one]));
  return filesOf(capabilities, listed, page, {
    // A file of a package out of the folder (`node_modules/<name>/…`) is read where the tree finds
    // the package.
    root: (file) => tree.diskPath(file),
    bundle: async (file) => {
      if (file.tag === "site-bundle") {
        const json: SiteBundleJson = {
          _tag: "Right",
          right: {
            name: bundle.name,
            ...(bundle.includeDrafts == null ? {} : { includeDrafts: bundle.includeDrafts }),
            ...listing,
            code: file.val.code ?? fault("the site bundle has no code"),
            media,
            paths: file.val.paths,
          },
        };
        return JSON.stringify(json);
      }
      // Each file of the bundle, linked to the provided packages of the page's build.
      if (file.tag === "code") {
        const { assets } = file.val;
        return linkBundle(codeOf(file.val.path).code, {
          "@beff/aula": `${assets}aula.js`,
          "@beff/aula-method": `${assets}aula-method.js`,
        });
      }
      if (file.tag === "source-map") return codeOf(file.val).map;
      if (file.tag === "markdown") {
        const one = project.get(file.val) ?? fault(`no video ${file.val}`);
        await using opened = await videoRun(capabilities);
        return markdownOf(engine, one);
      }
      return llmsTxt(engine, title, llmsSections(listing, projects));
    },
  });
}

/** The sections of `llms.txt`: the videos with a Markdown file, under the title of each series in
 * a library, else in one list. */
function llmsSections(listing: Listing, projects: readonly LocalVideo[]) {
  const withMarkdown = projects.filter((project) => project.page.article);
  const series = listing.series
    .map((one) => ({
      heading: one.title,
      videos: withMarkdown
        .filter((project) => one.videos.some((video) => video.id === project.id))
        .map((project) => ({
          id: project.id,
          title: project.title,
          ...(project.notice == null ? {} : { notice: project.notice }),
        })),
    }))
    .filter((one) => one.videos.length > 0);
  return listing.root === "library" ? series : [{ videos: series.flatMap((one) => one.videos) }];
}

/** The bytes of each file of `listed`: a page is its text, a copy is read from the page (`page`)
 * or from the root (`make.root`, the path on disk of a file of the root), a hosted file from its
 * host through the asset cache, and a file of the bundle is made by `make.bundle`. */
function filesOf(
  capabilities: Capabilities<FsCapability | HostedFilesCapability>,
  listed: readonly EngineSiteFile[],
  page: ReadonlyMap<string, URL>,
  make: { root: (file: string) => string; bundle: (file: BundleFile) => string | Promise<string> },
): Site {
  const read = (content: SiteContent): (() => Promise<Uint8Array>) => {
    if (content.tag === "text") return text(content.val);
    if (content.tag === "copy") {
      const { source, file } = content.val;
      const from = source === "page" ? (page.get(file) ?? fault(`no file ${file} in the site page`)) : make.root(file);
      return () => capabilities.fs.readFile(from);
    }
    if (content.tag === "hosted") {
      const hosted = content.val;
      return async () => {
        const [bytes] = await capabilities.hostedFiles([hosted]);
        return bytes ?? fault(`no bytes of ${hosted.url}`);
      };
    }
    return async () => text(await make.bundle(content.val))();
  };
  const files = new Map(listed.map((file) => [file.path, { contentType: file.contentType, read: read(file.content) }]));
  const copied = listed.filter(
    (file) => file.content.tag === "hosted" || (file.content.tag === "copy" && file.content.val.source === "root"),
  ).length;
  return { files, copied };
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
  capabilities: Capabilities<
    | AssetsCapability
    | RunStorageCapability
    | TexCapability
    | FsCapability
    | HostedFilesCapability
    | LogCapability
    | SourceMapsCapability
  >,
  options: SiteArguments,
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
  const { files, copied } = await siteFiles(
    capabilities,
    folder,
    { _tag: "Right", right: resolved },
    { base, hosts: copyAssets ? "site" : "public", copyAssets },
  );
  // The bytes of each file, before the old site goes: a file that cannot be read stops the command
  // with the old site in place.
  const written = await Promise.all([...files].map(async ([file, { read }]) => ({ file, bytes: await read() })));

  await capabilities.fs.mkdir(out, { recursive: true });
  // The video pages of an older run: the videos of its site bundle, each with every view and its
  // Markdown file, and the pages of its series, at their paths (`sitePaths` of the engine).
  const older = await olderVideos(capabilities, out);
  const engine = await getEngineMemoized(capabilities);
  const olderPaths = engine.site.sitePaths(
    older.videos.map((id) => ({ id, views: VIEWS.map((view) => view.path), markdown: true })),
    { build: "", series: older.series, hosted: [], localAssets: false },
  );
  const inOut = (file: string): string => path.join(out, ...file.split("/"));
  for (const { page } of olderPaths.series) {
    await capabilities.fs.rm(inOut(page.file), { force: true });
    await removeEmpty(capabilities, path.dirname(inOut(page.file)));
  }
  for (const video of olderPaths.videos) {
    if (video.markdown != null) {
      const markdown = inOut(video.markdown.file);
      await capabilities.fs.rm(markdown, { force: true });
      // The data file that an older run wrote for the article (#1283: the article reads the
      // loaded video now, and no run writes it), beside the Markdown file.
      await capabilities.fs.rm(path.join(path.dirname(markdown), "article.json"), { force: true });
    }
    // The page of each view, then the folders of the views.
    for (const view of video.views) await capabilities.fs.rm(inOut(view.file), { force: true });
    for (const view of video.views.toReversed()) await removeEmpty(capabilities, path.dirname(inOut(view.file)));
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
  capabilities.log.out(
    `${out}: ${String(resolved.projects.length)} videos, ${String(copied)} files, ${String(Math.ceil(bytes / 1024))} kB`,
  );
  return true;
}
