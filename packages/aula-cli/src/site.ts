// The files of a site (ADR 04): `siteFiles` makes the map from each path of a site to its media type
// and its bytes. `aula site` writes the map to its output folder; `aula web` serves it
// (web/server.ts). So the two have the same pages, the same site list and the same video bundles,
// by construction.
//
// The engine makes the list (`site-files` of its `site` interface, crates/aula-site): every path
// of the site, its media type, the HTML of each page (its title, its head and its language) and
// which hosted files the site has. This file reads the
// built page and what the repository gives, calls the engine once, and reads the bytes of each file of
// the list:
// - a page: its HTML, from the engine (`player-page`: the built page with its slots filled);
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
//   its source map, and the manifest `aula-bundle.json`, which the engine makes from the bytes of the other files of the bundle (`bundle-manifest`). The engine
//   writes the site list (`site-<build id>.json`) and `llms.txt` as text.
// A site with diagnostics (`aula web`) has the page and a site list that carries them.

import { createHash } from "node:crypto";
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
  planned,
  Problems,
  type ManifestFile,
  type SiteContent,
  type SiteFile as EngineSiteFile,
  type SiteFilesOptions,
  type SiteSource,
  type SiteSourceVideo,
  type SiteBuilt,
  wrongArgument,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { NarrationLanguage } from "@beff/aula";
import { firstParagraph, type LoadedWorkspace, siteCode, type WorkspaceBundle, type LocalVideo } from "aula-project";
import { printErrors } from "@beff/client";

import type { HostedFilesCapability } from "./capabilities.ts";
import type { LogCapability } from "aula-engine/capability";
import type { FsCapability } from "aula-voice/node";
import { nodeTree } from "./bundler.ts";
import { cliVersion, PACKAGE, packageFile, sharedFiles } from "./package.ts";
import { Parsers, type ProvidedModules } from "./parsers.ts";
import { resolveRepositoryProjects } from "./workspace-load.ts";

/** The options of `aula site`: absolute folders, the base path (null: none), whether draft
 * videos are included, and whether the site has the hosted files (`--copy-assets`). */
export interface SiteArguments {
  folder: string;
  out: string;
  base: string | null | undefined;
  includeDrafts?: boolean | null | undefined;
  copyAssets?: boolean | null | undefined;
  /** True when `aula build` writes its site into the current folder, which may be the repository. */
  insideRepository?: boolean | null | undefined;
  /** The voice whose cues `aula build --narration` made: the page data names it, and the player
   * starts with it. None: each video's recommended voice. */
  narrator?: string | null | undefined;
  /** The URL of the host data of the host of the site, from the site root (`aula build`:
   * `aula-host.json`): the page data names it. The site then bundles only the voices of
   * `bundle.voices`, as the host has only those. None: no host data. */
  host?: string | null | undefined;
}

/** A file of a site: its media type, and a function that reads its bytes. */
interface SiteFileBytes {
  contentType: string;
  read: () => Promise<Uint8Array>;
}

/** The files of a site (`siteFiles`) by path (`index.html`, `<video>/media/a/b.png`), how many of
 * them are copies (its media files and its hosted files), the paths of the files of the player
 * (the copies of the built page), and what the site is (`built` of the engine). */
export interface Site {
  files: ReadonlyMap<string, SiteFileBytes>;
  copied: number;
  player: ReadonlySet<string>;
  built: SiteBuilt;
}

/** The videos of a folder and what its repository gives the site, as `resolveRepositoryProjects` gives
 * them, or the diagnostics of its code. */
export type Resolved = Either<
  Diagnostic[],
  Pick<LoadedWorkspace, "root" | "title" | "description" | "series"> & {
    projects: LocalVideo[];
    bundle: WorkspaceBundle;
    inputs: readonly string[];
    bundled: "all" | readonly string[];
    /** The `cloud` of the repository's `aula.json`: the aula-cloud install of the hosted files. */
    cloud: string | null | undefined;
    /** The `language` of the repository's `aula.json`. */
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
  narrator?: string | null | undefined;
  host?: string | null | undefined;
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

/** The files of the page, as paths from its folder, each with the URL to read it from: the npm
 * package ships a file of the page that is the same as another file of the package one time
 * (`packageFile`). */
async function pageFiles(capabilities: Capabilities<FsCapability | RunStorageCapability>): Promise<Map<string, URL>> {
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
      packageFile(capabilities, shared, own + file, PACKAGE, (specifier) => new URL(import.meta.resolve(specifier))),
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
  const common = {
    ...(options.base == null ? {} : { base: options.base }),
    localAssets: options.hosts === "site",
    aula: await cliVersion(capabilities, PACKAGE),
  };
  const list = (
    videos: SiteSourceVideo[],
    source: SiteSource | null | undefined,
    given: Omit<SiteFilesOptions, keyof typeof common>,
  ) =>
    planned(capabilities, () =>
      engine.site.siteFiles(videos, source, index, [...page.keys()], { ...common, ...given }),
    );
  if (resolved._tag === "Left") {
    const listed = list([], undefined, { diagnostics: resolved.left });
    return filesOf(capabilities, listed, page, {
      repository: (file) => fault(`a site with diagnostics has no file ${file}`),
      bundle: (file) => fault(`no ${file.tag}`),
    });
  }
  const { projects, bundle, language } = resolved.right;
  const tree = nodeTree(capabilities, folder);
  const source: SiteSource = {
    root: resolved.right.root,
    title: resolved.right.title,
    description: resolved.right.description,
    descriptionPresent: typeof resolved.right.description !== "undefined",
    language,
    series: resolved.right.series.map((series) => ({
      id: series.id,
      title: series.title,
      description: series.description,
      descriptionPresent: typeof series.description !== "undefined",
    })),
  };
  const videos: SiteSourceVideo[] = projects.map((project) => {
    const description = firstParagraph(project);
    return {
      id: project.id,
      title: project.title,
      series: project.series,
      ...(description == null ? {} : { description }),
      chapters: project.chapterPlaces.map((place) => place.file),
      article: project.page.article,
      slides: project.page.slides,
      ...(project.notice == null ? {} : { notice: project.notice }),
      language: project.language,
      narrator: project.narrator,
      ...(project.music === false ? {} : { music: { track: project.music.track, seed: project.music.seed } }),
      file: project.file,
    };
  });
  // A site with copies of the hosted files, or with a host, has only the voices of `bundle.voices`.
  const bundled =
    options.copyAssets || options.host != null
      ? resolved.right.bundled === "all"
        ? ({ tag: "all" } as const)
        : { tag: "ids" as const, val: Array.from(resolved.right.bundled) }
      : undefined;
  const { cloud } = resolved.right;
  const listed = list(videos, source, {
    code: siteCode(bundle.metafile, bundle.entry, await providedModules(capabilities, page)),
    ...(bundled == null ? {} : { bundled }),
    ...(cloud == null ? {} : { cloud }),
    ...(options.narrator == null ? {} : { narrator: options.narrator }),
    ...(options.host == null ? {} : { host: options.host }),
  });
  const code = new Map(bundle.files.map((file) => [file.path, file]));
  const codeOf = (file: string) => code.get(file) ?? fault(`no file ${file} in the bundle`);
  return filesOf(capabilities, listed, page, {
    // A file of a package out of the folder (`node_modules/<name>/…`) is read where the tree finds
    // the package.
    repository: (file) => tree.diskPath(file),
    bundle: async (file) => {
      // Each file of the bundle, linked to the module of each provided package in its bundle.
      if (file.tag === "code") return engine.site.linkBundle(codeOf(file.val.path).code, file.val.links);
      if (file.tag === "source-map") return codeOf(file.val).map;
      return fault("no file of the bundle");
    },
  });
}

/** The bytes of each file of `listed`: a page is its text, a copy is read from the page (`page`)
 * or from the repository (`make.repository`, the path on disk of a file of the repository), a hosted file from its
 * host through the asset cache, the manifest of a video bundle from the bytes of the other files
 * of its folder (`bundle-manifest` of the engine), and another file of the bundle is made by
 * `make.bundle`. */
function filesOf(
  capabilities: Capabilities<FsCapability | HostedFilesCapability | RunStorageCapability>,
  { files: listed, copied, built }: { files: readonly EngineSiteFile[]; copied: number; built: SiteBuilt },
  page: ReadonlyMap<string, URL>,
  make: {
    repository: (file: string) => string;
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
      const from =
        source === "page" ? (page.get(file) ?? fault(`no file ${file} in the site page`)) : make.repository(file);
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
  // The files of the player: the copies of the built page.
  const player = new Set(
    listed.flatMap((file) => (file.content.tag === "copy" && file.content.val.source === "page" ? [file.path] : [])),
  );
  return { files, copied, player, built };
}

/** What a written site is: what the engine says of it (`built`), and the path, the SHA-256 and
 * the size of each file of its player. */
export interface SiteWritten {
  readonly built: SiteBuilt;
  readonly player: readonly { readonly path: string; readonly sha256: string; readonly bytes: number }[];
}

/** `aula site`: writes the files of the site of the folder (`siteFiles`) into `out`. When a chapter
 * of any video fails, it writes nothing: it prints the diagnostics of every failed chapter on
 * stderr, and the result is false. */
export async function site(
  capabilities: Capabilities<
    AssetsCapability | RunStorageCapability | FsCapability | HostedFilesCapability | LogCapability
  >,
  options: SiteArguments,
): Promise<boolean> {
  return (await writeSite(capabilities, options)) != null;
}

/** `site`, with what the written site is; null when a chapter fails. */
export async function writeSite(
  capabilities: Capabilities<
    AssetsCapability | RunStorageCapability | FsCapability | HostedFilesCapability | LogCapability
  >,
  options: SiteArguments,
): Promise<SiteWritten | null | undefined> {
  const { folder, out, base, includeDrafts: includeDraftsValue = false, copyAssets: copyAssetsValue = false } = options;
  const includeDrafts = includeDraftsValue ?? false;
  const copyAssets = copyAssetsValue ?? false;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give the folder of an aula.json");
  }
  const engine = await getEngineMemoized(capabilities);
  if (options.insideRepository !== true) planned(capabilities, () => engine.site.siteOut(folder, out));
  const resolved = await resolveRepositoryProjects(capabilities, folder, includeDrafts);
  if (resolved._tag === "Left") throw new Problems(resolved.left);
  const { projects } = resolved.right;
  // A build does not finish with a chapter that fails: no file is written.
  const failed = scriptProblems(projects);
  if (failed.length > 0) {
    const problems = engine.engine.renderDiagnostics(failed);
    if (problems !== "") capabilities.log.err(problems.trimEnd());
    return null;
  }
  const { files, copied, player, built } = await siteFiles(capabilities, folder, resolved, {
    base,
    hosts: copyAssets ? "site" : "public",
    copyAssets,
    narrator: options.narrator,
    host: options.host,
  });
  // The bytes of each file, before the old site goes: a file that cannot be read stops the command
  // with the old site in place.
  const written = await Promise.all([...files].map(async ([file, { read }]) => ({ file, bytes: await read() })));
  const players = written
    .filter(({ file }) => player.has(file))
    .map(({ file, bytes }) => ({
      path: file,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
    }));
  // A site with no videos has no files: it is a success and changes nothing.
  if (written.length === 0) return { built, player: players };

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
  return { built, player: players };
}
