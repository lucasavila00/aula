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
// - a hosted file (`aula-cdn/<key>`, only with `--copy-cdn` and in `aula web`):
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

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import {
  type BuildError,
  type BuildMetadata,
  type CloudLanguage,
  CONTRACT,
  HOST_FILE,
  type NarrationVoice,
  NPM_FOLDER,
  npmId,
  Parsers as CloudParsers,
  type Snapshot,
} from "aula-cloud-core";
import type { NarrationLanguage } from "@beff/aula";
import {
  type BundleFile,
  type Either,
  fault,
  parseJson,
  type Diagnostic,
  getCatalogMemoized,
  getEngine,
  getEngineMemoized,
  planned,
  Problems,
  settled,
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
import { firstParagraph, type LoadedWorkspace, siteCode, type WorkspaceBundle, type LocalVideo } from "aula-project";
import { getDeclaredRepositoryMemoized } from "aula-project/node";
import type { NarratorCapability } from "aula-voice";

import type { EnvCapability, HostedFilesCapability } from "./capabilities.ts";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { FsCapability } from "aula-voice/node";
import { nodeTree } from "./bundler.ts";
import { type CheckError, checkRepository } from "./commands.ts";
import { narrateCloudCues, startNarration } from "./cloud-narration.ts";
import { cliVersion, PACKAGE, packageFile, sharedFiles } from "./package.ts";
import { Parsers, type ProvidedModules } from "./parsers.ts";
import { stillPng } from "./still-png.ts";
import { tempFolder } from "./temp.ts";
import { resolveRepositoryProjects } from "./workspace-load.ts";

/** The options of `aula site`: absolute folders, the base path (null: none), whether draft
 * videos are included, and whether the site has the hosted files (`--copy-cdn`). */
export interface SiteArguments {
  folder: string;
  out: string;
  base: string | null | undefined;
  includeDrafts?: boolean | null | undefined;
  copyCdn?: boolean | null | undefined;
  /** True when `aula site --json-metadata` writes its site into the current folder, which may be
   * the repository. */
  insideRepository?: boolean | null | undefined;
  /** The voice whose cues `aula site --narration --narrator-url` made: the page data names it,
   * and the player starts with it. None: each video's initial voice. */
  narrator?: string | null | undefined;
  /** The URL of the host data of the host of the site, from the site root
   * (`aula site --narration --narrator-url`: `aula-host.json`): the page data names it. The site
   * then bundles only the voices of `bundle.voices`, as the host has only those. None: no host data. */
  host?: string | null | undefined;
  /** True when `runSite` needs the SHA-256 of each player file (`--json-metadata`). */
  hashPlayer?: boolean | null | undefined;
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

/** How `siteFiles` makes a site: its base path (null: none), whether the page loads the hosted
 * files from `aula-cdn/<key>` of the site, and whether the site lists only the voices of
 * `bundle.voices`. */
export interface SiteBuildOptions {
  base: string | null | undefined;
  copyCdn: boolean;
  bundleVoices: boolean;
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

/** The module of each package that the player provides (`aula-npm/assets/<build>/provided.json` of
 * the page, which its build writes): the code of a video bundle imports them. */
async function providedModules(
  capabilities: Capabilities<FsCapability>,
  page: ReadonlyMap<string, URL>,
): Promise<ProvidedModules> {
  const at =
    [...page].find(([file]) => /^aula-npm\/assets\/[^/]+\/provided\.json$/.test(file))?.[1] ??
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
 * hosted files in the site (`copyCdn`), their copies. With diagnostics, the site has only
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
    localAssets: options.copyCdn,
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
      preNarrators: [...project.preNarrators],
      ...(project.music === false ? {} : { music: { track: project.music.track, seed: project.music.seed } }),
      file: project.file,
    };
  });
  // A site with copies of the hosted files, or with a host, has only the voices of `bundle.voices`.
  const bundled =
    options.bundleVoices || options.host != null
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
  // The files of the player: the copies of the built page in `aula-npm/`.
  const player = new Set(listed.flatMap((file) => (file.path.startsWith(NPM_FOLDER) ? [file.path] : [])));
  return { files, copied, player, built };
}

/** What a written site is: what the engine says of it (`built`), and the path in `aula-npm/` and
 * the SHA-256 of each file of its player. */
interface SiteWritten {
  readonly built: SiteBuilt;
  readonly npm: readonly { readonly path: string; readonly sha256: string }[];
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
async function writeSite(
  capabilities: Capabilities<
    AssetsCapability | RunStorageCapability | FsCapability | HostedFilesCapability | LogCapability
  >,
  options: SiteArguments,
): Promise<SiteWritten | null | undefined> {
  const { folder, out, base, includeDrafts: includeDraftsValue = false, copyCdn: copyCdnValue = false } = options;
  const includeDrafts = includeDraftsValue ?? false;
  const copyCdn = copyCdnValue ?? false;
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
    copyCdn,
    bundleVoices: copyCdn,
    narrator: options.narrator,
    host: options.host,
  });
  // The bytes of each file, before the old site goes: a file that cannot be read stops the command
  // with the old site in place.
  const written = await Promise.all([...files].map(async ([file, { read }]) => ({ file, bytes: await read() })));
  const npm =
    options.hashPlayer === true
      ? written
          .filter(({ file }) => player.has(file))
          .map(({ file, bytes }) => ({
            path: file.slice(NPM_FOLDER.length),
            sha256: createHash("sha256").update(bytes).digest("hex"),
          }))
      : [];
  // A site with no videos has no files: it is a success and changes nothing.
  if (written.length === 0) return { built, npm };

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
  return { built, npm };
}

/** The options of `aula site <out>` from the command line: the site, and the optional cloud
 * options. Each cloud option is independent of the others. */
export interface SiteCommandOptions extends SiteArguments {
  readonly narration?: string | null | undefined;
  readonly jsonMetadata?: string | null | undefined;
  readonly thumbnails?: string | null | undefined;
}

/** What `runSite` uses. */
type SiteCommandCapabilities = Capabilities<
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FsCapability
  | HostedFilesCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | RunStorageCapability
>;

/** The page of the lite player, among the files of the player (a path in `aula-npm/`). */
const LITE = "lite.html";

/** Reads the JSON snapshot file that the check wrote, or gives a defect of aula. */
async function readSnapshot(capabilities: Capabilities<FsCapability>, file: string): Promise<Snapshot> {
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") fault(`the snapshot of the check is not JSON: ${json.left.message}`, "report it");
  const parsed = CloudParsers.Snapshot.safeParse(json.right);
  if (!parsed.success) fault(`the snapshot of the check is not one: ${printErrors(parsed.errors)}`, "report it");
  return parsed.data;
}

/** Whether `tag` is a language that aula-cloud narrates. */
const isCloudLanguage = (tag: string): tag is CloudLanguage => tag === "en" || tag === "es" || tag === "pt-BR";

/** The voice of the install at `url` for the repository in `folder` (`POST /start`), or null when
 * the repository has no `aula.json` that reads: then the check fails and says why. */
async function startOf(
  capabilities: Capabilities<AssetsCapability | FsCapability | HttpCapability | RunStorageCapability>,
  cwd: string,
  folder: string,
  url: string,
  aula: string,
): Promise<NarrationVoice | null | undefined> {
  const declared = await settled(getDeclaredRepositoryMemoized(capabilities, cwd, folder));
  if (declared._tag === "Left" || declared.right == null) return null;
  const { language } = declared.right;
  const { languages } = await getCatalogMemoized(capabilities);
  const tag = languages.find((row) => row.language === language)?.tag;
  if (tag == null || !isCloudLanguage(tag)) return fault(`aula-cloud narrates no ${tag ?? language}`, "report it");
  return startNarration(capabilities, url, { contract: CONTRACT, aula, language: tag });
}

/** The errors of the check as the metadata file writes them. */
const asBuildErrors = (errors: readonly CheckError[]): BuildError[] =>
  errors.map(({ video, chapter, message, fix }) => ({
    video,
    chapter: chapter == null ? null : chapter,
    message,
    fix: fix == null ? null : fix,
  }));

/** Writes the metadata file of contract 1. */
async function writeMetadata(
  capabilities: Capabilities<FsCapability>,
  file: string,
  metadata: BuildMetadata,
): Promise<void> {
  await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
  await capabilities.fs.writeFile(file, `${JSON.stringify(metadata)}\n`);
}

/** `aula site <out>`: checks the repository, then writes the site. Each cloud option adds one
 * step. Without them, the command works as a plain site. With `--json-metadata`, a check error
 * or a thumbnail that cannot be drawn writes `result: "failed"` and the command is still true. */
export async function runSite(
  capabilities: SiteCommandCapabilities,
  cwd: string,
  options: SiteCommandOptions,
): Promise<boolean> {
  const aula = await cliVersion(capabilities, PACKAGE);
  const jsonMetadata = options.jsonMetadata;
  const narrationUrl = options.narration;
  const thumbnails = options.thumbnails;
  const includeDrafts = options.includeDrafts ?? false;
  const wantScenes = jsonMetadata != null || thumbnails != null;
  const voice = narrationUrl == null ? null : await startOf(capabilities, cwd, options.folder, narrationUrl, aula);
  await using work = await tempFolder(capabilities, path.join(capabilities.env.temp, "aula-site-"));
  const headSnapshot = wantScenes && jsonMetadata != null ? path.join(work.path, "snapshot.json") : null;
  const scenes = new Map<string, Uint8Array>();
  const errors: CheckError[] = [];
  const elapsed = (start: number): number => Math.max(0, Math.round(capabilities.clock.now() - start));

  let start = capabilities.clock.now();
  const ok = await checkRepository(
    capabilities,
    cwd,
    options.folder,
    [],
    false,
    includeDrafts,
    undefined,
    !wantScenes,
    headSnapshot,
    jsonMetadata == null ? undefined : errors,
    wantScenes ? scenes : undefined,
  );
  const check = elapsed(start);
  const fail = async (checks: readonly BuildError[]): Promise<boolean> => {
    if (jsonMetadata == null) return false;
    await writeMetadata(capabilities, jsonMetadata, {
      contract: CONTRACT,
      aula,
      result: "failed",
      errors: checks,
      times: { check },
    });
    return true;
  };
  if (!ok) return fail(asBuildErrors(errors));

  let narration:
    | {
        narrator: string;
        cueVoice: string;
        cueBuild: string;
        cueHashes: readonly string[];
      }
    | null
    | undefined = null;
  let narrated = 0;
  if (narrationUrl != null) {
    if (voice == null) return fault("the check passed, and the narration did not start", "report it");
    start = capabilities.clock.now();
    const made = await narrateCloudCues(capabilities, cwd, options.folder, narrationUrl, voice.cueVoice);
    narrated = elapsed(start);
    narration = {
      narrator: voice.narrator,
      cueVoice: voice.cueVoice,
      cueBuild: made.cueBuild,
      cueHashes: made.cueHashes,
    };
  }

  start = capabilities.clock.now();
  const written = await writeSite(capabilities, {
    ...options,
    includeDrafts,
    insideRepository: jsonMetadata != null,
    narrator: voice?.narrator,
    host: narrationUrl == null ? undefined : HOST_FILE,
    hashPlayer: jsonMetadata != null,
  });
  if (written == null) {
    if (jsonMetadata != null) return fail([{ video: null, chapter: null, message: "the site failed", fix: null }]);
    return false;
  }

  const thumbnailPaths = new Map<string, string>();
  if (thumbnails != null) {
    await capabilities.fs.mkdir(thumbnails, { recursive: true });
    for (const video of written.built.videos) {
      const scene = scenes.get(video.id);
      if (scene == null) {
        const missing: BuildError = {
          video: video.id,
          chapter: null,
          message: `the thumbnail of ${video.id} cannot be drawn`,
          fix: "fix the thumbnail of the video",
        };
        if (jsonMetadata != null) return fail([missing]);
        capabilities.log.err(missing.message);
        return false;
      }
      const file = path.join(thumbnails, `${video.id}.png`);
      await capabilities.fs.writeFile(file, stillPng(scene));
      thumbnailPaths.set(video.id, file);
    }
  }

  if (jsonMetadata != null) {
    const { built, npm } = written;
    if (!npm.some((file) => file.path === LITE)) fault(`the player has no ${NPM_FOLDER}${LITE}`, "report it");
    const snapshot = await readSnapshot(capabilities, headSnapshot ?? fault("no snapshot of the check", "report it"));
    const metadata: BuildMetadata = {
      contract: CONTRACT,
      aula,
      result: "built",
      times: {
        check,
        narration: narrationUrl == null ? null : narrated,
        site: elapsed(start),
      },
      site: {
        root: built.root,
        series: built.series.map(({ title, videos }) => ({ title, videos })),
      },
      videos: built.videos.map(({ id, title, description, chapters, page }) => ({
        id,
        title,
        description: description == null ? null : description,
        chapters,
        page,
        thumbnail: thumbnailPaths.get(id) == null ? null : thumbnailPaths.get(id),
      })),
      npm: { id: await npmId(npm), lite: LITE },
      cdn: built.hosted.map(({ key, sha256, bytes }) => ({ key, sha256, bytes })),
      narration,
      snapshot,
    };
    await writeMetadata(capabilities, jsonMetadata, metadata);
  }
  return true;
}
