// The files of a site (ADR 04): `siteFiles` makes the map from each path of a site to its media type
// and its bytes. `aula site` writes the map to its output folder; `aula web` serves it
// (web/server.ts). So the two have the same pages, the same site list and the same video bundles,
// by construction.
//
// The engine makes the list (`site-files` of its `site` interface, crates/aula-site): every path
// of the site, its media type, the HTML of each page (its title, its head, its language and its
// splash, in the language of the root) and which hosted files the site has. This file reads the
// built page and what the root gives, calls the engine once, and reads the bytes of each file of
// the list:
// - a page: its HTML, from the engine (`player-page`: the built page with its slots filled, for
//   the player's `aula-player.json`);
// - a copy: a file of the web app (packages/aula-player, built into web/site/, with the license
//   texts of the packages that its build inlines and the notices of its wasm and data files), or
//   an imported file of a scene (`media/`: clips, pictures and fonts, `import logo from
//   "./logo.svg"`, in the `media/` of the bundle of each video that imports it);
// - a hosted file (`aula-assets/<sha256>/<file>`, only with `--copy-assets` and in `aula web`):
//   the files of the voices of the site, of the tagger of the language and the stems of the music
//   beds, from the CLI's asset cache;
// - a file of the bundle of a video (`<video>/`): a file of the code of the `WorkspaceBundle`
//   that the video loads (split at each `import()`, ADR 16, linked by `link-bundle` of the engine
//   to the module of each package that the player provides, a text file of the same bundle) and
//   its source map, the Markdown file
//   of the video (`videoMarkdown` of the engine), and the manifest `aula-bundle.json`, which the
//   engine makes from the bytes of the other files of the bundle (`bundle-manifest`). The engine
//   writes the site list (`site-<build id>.json`) and `llms.txt` as text.
// A site with diagnostics (`aula web`) has the page and a site list that carries them.

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import {
  type BundleFile,
  type Either,
  fault,
  parseJson,
  type Diagnostic,
  getEngine,
  getEngineMemoized,
  type PageVideo,
  planned,
  Problems,
  type ManifestFile,
  type SiteContent,
  type SiteFile as EngineSiteFile,
  type SiteFilesOptions,
  type SiteListing,
  videoMarkdown,
  wrongArgument,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { NarrationLanguage } from "@beff/aula";
import {
  firstParagraph,
  type LoadedWorkspace,
  siteCode,
  siteListing,
  type WorkspaceBundle,
  type LocalVideo,
} from "aula-project";
import { uiStrings, viewOf, viewsOf } from "aula-site";
import { printErrors } from "@beff/client";

import type { HostedFilesCapability } from "./capabilities.ts";
import type { LogCapability } from "aula-engine/capability";
import type { FsCapability } from "aula-voice/node";
import { nodeTree } from "./bundler.ts";
import { cliVersion, PACKAGE, packageFile, sharedFiles } from "./package.ts";
import { Parsers, type ProvidedModules } from "./parsers.ts";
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

/** The files of a site (`siteFiles`) by path (`index.html`, `<video>/media/a/b.png`), and how many
 * of them are copies: its media files and its hosted files. */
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
    bundled: "all" | readonly string[];
    /** The `language` of the root's `aula.json`. */
    language: NarrationLanguage;
  }
>;

/** How `siteFiles` makes a site: its base path (null: none), where the page loads the hosted files
 * (`site`: from the site's copies at `aula-assets/`), and whether the site bundles only the voices
 * of `bundle.voices` (`--copy-assets`). */
export interface SiteBuildOptions {
  base: string | null | undefined;
  hosts: "public" | "site";
  copyAssets: boolean;
}

/** The folder of the built page. */
const PAGE = new URL("web/site/", PACKAGE);
const PAGE_FOLDER = fileURLToPath(PAGE);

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

/** The diagnostics of the scripts of `projects` that do not read, in the open aula run. */
function scriptProblems(projects: readonly LocalVideo[]): Diagnostic[] {
  return projects.flatMap((project) => {
    const script = project.script();
    return script._tag === "Left" ? script.left : [];
  });
}

/** `<video>/index.md` of `project`: all its text as Markdown (`videoMarkdown` of the engine).
 * A chapter that does not read has no text: the bundle manifest hashes this file, so a broken
 * chapter in `aula web` must not stop the page from loading the bundle's code (which reports the
 * error of that chapter). */
function markdownOf(capabilities: Capabilities<RunStorageCapability>, project: LocalVideo): string {
  const texts = project.texts();
  return videoMarkdown(capabilities, project.title, texts._tag === "Left" ? [] : texts.right, project.notice);
}

/** The files of the page, as paths from its folder, each with the URL to read it from: the npm
 * package ships a file of the page that is the same as another file of the package one time
 * (`packageFile`). */
async function pageFiles(capabilities: Capabilities<FsCapability>): Promise<Map<string, URL>> {
  if (!capabilities.fs.existsSync(new URL("index.html", PAGE))) {
    fault("the site page is not built", "run `pnpm --filter @beff/aula-player build`");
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

/** The module of each package that the player provides (`assets/<build>/provided.json` of the
 * page, which its build writes): the code of a video bundle imports them. */
async function providedModules(
  capabilities: Capabilities<FsCapability>,
  page: ReadonlyMap<string, URL>,
): Promise<ProvidedModules> {
  const at =
    [...page].find(([file]) => /^assets\/[^/]+\/provided\.json$/.test(file))?.[1] ??
    fault("the site page has no provided.json", "run `pnpm --filter @beff/aula-player build`");
  const json = parseJson(await capabilities.fs.readFile(at, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.ProvidedModules.safeParse(json.right);
  if (!parsed.success) throw new Error(`${at.href}: ${printErrors(parsed.errors)}`);
  return parsed.data;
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

/** A file of a site made of `content`. */
const text = (content: string) => (): Promise<Uint8Array> => Promise.resolve(new TextEncoder().encode(content));

/** The files of the site of `folder` (ADR 04), as the engine lists them (`site-files`): the page, a
 * page for each video, the site list (`site-<id>.json`), the bundle of each video and, with the
 * hosted files in the site (`hosts: "site"`), their copies. With diagnostics, the site has only
 * the page and the site list, which carries them. */
export async function siteFiles(
  capabilities: Capabilities<AssetsCapability | FsCapability | HostedFilesCapability | RunStorageCapability>,
  folder: string,
  resolved: Resolved,
  options: SiteBuildOptions,
): Promise<Site> {
  const engine = await getEngineMemoized(capabilities);
  const page = await pageFiles(capabilities);
  const index = await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8");
  const player = await capabilities.fs.readFile(path.join(PAGE_FOLDER, "aula-player.json"), "utf8");
  const common = {
    ...(options.base == null ? {} : { base: options.base }),
    localAssets: options.hosts === "site",
    aula: await cliVersion(capabilities, PACKAGE),
  };
  const list = (videos: PageVideo[], given: Omit<SiteFilesOptions, keyof typeof common>) =>
    planned(capabilities, () =>
      engine.site.siteFiles(videos, index, player, [...page.keys()], { ...common, ...given }),
    );
  if (resolved._tag === "Left") {
    // A site with diagnostics has no root language: its page is in English.
    const language = "en";
    const listed = list([], {
      language,
      splash: splashStrings(language),
      diagnostics: resolved.left,
    });
    return filesOf(capabilities, listed, page, {
      root: (file) => fault(`a site with diagnostics has no file ${file}`),
      bundle: (file) => fault(`no ${file.tag}`),
    });
  }
  const { projects, bundle, language } = resolved.right;
  const tree = nodeTree(capabilities, folder);
  // The listing and the description of each page read the first paragraph of each video: they
  // run the code of the chapters.
  const listing = siteListing(resolved.right, projects);
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const listedListing: SiteListing = {
    root: listing.root,
    title: listing.title,
    description: listing.description,
    descriptionPresent: typeof listing.description !== "undefined",
    series: listing.series.map((series) => ({
      id: series.id,
      title: series.title,
      description: series.description,
      descriptionPresent: typeof series.description !== "undefined",
      videos: series.videos.map((video) => {
        const project = projectById.get(video.id) ?? fault(`no video ${video.id} in the site`);
        return {
          id: video.id,
          title: video.title,
          description: video.description,
          chapters: video.chapters,
          views: video.views,
          notice: project.notice,
          markdown: project.page.article,
        };
      }),
    })),
  };
  const videos: PageVideo[] = projects.map((project) => {
    const views = viewsOf(project.page);
    const description = firstParagraph(project);
    return {
      video: { id: project.id, views: views.map((view) => viewOf(view).path), markdown: project.page.article },
      title: project.title,
      ...(description == null ? {} : { description }),
      labels: views.map((view) => uiStrings(project.language).views[view]),
      language: project.language,
      narrator: project.narrator,
      ...(project.music === false ? {} : { music: { track: project.music.track, seed: project.music.seed } }),
      file: project.file,
      chapters: project.chapterPlaces.map((place) => place.file),
    };
  });
  const bundled = options.copyAssets
    ? resolved.right.bundled === "all"
      ? ({ tag: "all" } as const)
      : { tag: "ids" as const, val: Array.from(resolved.right.bundled) }
    : undefined;
  const listed = list(videos, {
    language,
    splash: splashStrings(language),
    code: siteCode(bundle.metafile, bundle.entry, await providedModules(capabilities, page)),
    listing: listedListing,
    ...(bundled == null ? {} : { bundled }),
  });
  const code = new Map(bundle.files.map((file) => [file.path, file]));
  const codeOf = (file: string) => code.get(file) ?? fault(`no file ${file} in the bundle`);
  const project = new Map(projects.map((one) => [one.id, one]));
  return filesOf(capabilities, listed, page, {
    // A file of a package out of the folder (`node_modules/<name>/…`) is read where the tree finds
    // the package.
    root: (file) => tree.diskPath(file),
    bundle: async (file) => {
      // Each file of the bundle, linked to the module of each provided package in its bundle.
      if (file.tag === "code") return engine.site.linkBundle(codeOf(file.val.path).code, file.val.links);
      if (file.tag === "source-map") return codeOf(file.val).map;
      if (file.tag === "markdown") {
        const one = project.get(file.val) ?? fault(`no video ${file.val}`);
        return markdownOf(capabilities, one);
      }
      return fault("no file of the bundle");
    },
  });
}

/** The bytes of each file of `listed`: a page is its text, a copy is read from the page (`page`)
 * or from the root (`make.root`, the path on disk of a file of the root), a hosted file from its
 * host through the asset cache, the manifest of a video bundle from the bytes of the other files
 * of its folder (`bundle-manifest` of the engine), and another file of the bundle is made by
 * `make.bundle`. */
function filesOf(
  capabilities: Capabilities<FsCapability | HostedFilesCapability | RunStorageCapability>,
  listed: readonly EngineSiteFile[],
  page: ReadonlyMap<string, URL>,
  make: {
    root: (file: string) => string;
    bundle: (file: Exclude<BundleFile, { tag: "manifest" }>) => string | Promise<string>;
  },
): Site {
  const manifest =
    (at: string, { head, files: inBundle }: ManifestFile) =>
    async (): Promise<Uint8Array> => {
      const folder = at.slice(0, at.lastIndexOf("/") + 1);
      const bytes = await Promise.all(
        inBundle.map(async (file) => {
          const one = files.get(`${folder}${file}`) ?? fault(`no file ${folder}${file} in the site`);
          return { path: file, bytes: await one.read() };
        }),
      );
      return new TextEncoder().encode(getEngine(capabilities).site.bundleManifest(head, bytes));
    };
  const read = (at: string, content: SiteContent): (() => Promise<Uint8Array>) => {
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
    const made = content.val;
    if (made.tag === "manifest") return manifest(at, made.val);
    return async () => text(await make.bundle(made))();
  };
  const files: Map<string, SiteFileBytes> = new Map(
    listed.map((file) => [file.path, { contentType: file.contentType, read: read(file.path, file.content) }]),
  );
  const copied = listed.filter(
    (file) => file.content.tag === "hosted" || (file.content.tag === "copy" && file.content.val.source === "root"),
  ).length;
  return { files, copied };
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
    AssetsCapability | RunStorageCapability | FsCapability | HostedFilesCapability | LogCapability
  >,
  options: SiteArguments,
): Promise<boolean> {
  const { folder, out, base, includeDrafts: includeDraftsValue = false, copyAssets: copyAssetsValue = false } = options;
  const includeDrafts = includeDraftsValue ?? false;
  const copyAssets = copyAssetsValue ?? false;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give the folder of an aula.json");
  }
  const engine = await getEngineMemoized(capabilities);
  planned(capabilities, () => engine.site.siteOut(folder, out));
  const resolved = await resolveRootProjects(capabilities, folder, includeDrafts);
  if (resolved._tag === "Left") throw new Problems(resolved.left);
  const { projects } = resolved.right;
  if (projects.length === 0) return true;
  // A build does not finish with a chapter that fails: no file is written.
  const failed = scriptProblems(projects);
  if (failed.length > 0) {
    await printDiagnostics(capabilities, folder, failed, (line) => capabilities.log.err(line.trimEnd()));
    return false;
  }
  const { files, copied } = await siteFiles(capabilities, folder, resolved, {
    base,
    hosts: copyAssets ? "site" : "public",
    copyAssets,
  });
  // The bytes of each file, before the old site goes: a file that cannot be read stops the command
  // with the old site in place.
  const written = await Promise.all([...files].map(async ([file, { read }]) => ({ file, bytes: await read() })));

  await capabilities.fs.mkdir(out, { recursive: true });
  // The files of the earlier run, then each parent of theirs that is empty, deepest first.
  const removal = planned(capabilities, () => engine.site.earlierFiles(out));
  const inOut = (file: string): string => path.join(out, ...file.split("/"));
  for (const file of removal.files) await capabilities.fs.rm(inOut(file), { force: true });
  for (const parent of removal.folders) {
    const at = inOut(parent);
    if (capabilities.fs.existsSync(at) && (await capabilities.fs.readdir(at)).length === 0) {
      await capabilities.fs.rm(at, { recursive: true });
    }
  }
  let bytes = 0;
  for (const { file, bytes: data } of written) {
    const to = path.join(out, ...file.split("/"));
    await capabilities.fs.mkdir(path.dirname(to), { recursive: true });
    await capabilities.fs.writeFile(to, data);
    bytes += data.length;
  }
  capabilities.log.out(engine.site.siteLine(out, projects.length, copied, BigInt(bytes)));
  return true;
}
