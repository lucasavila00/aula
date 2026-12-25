// The files of a site (ADR 04): `siteFiles` makes the map from each path of a site to its media type
// and its bytes. `aula build` writes the map to its output folder.
//
// The site crate (crates/aula-site) makes the list (`siteFiles` of `Site`): every path of
// the site, its media type, the HTML of each page (its title, its head and its language), the text of
// each file of the code and which hosted files the site has. This file reads the built page, the
// imported files of the scenes and what the repository gives, calls the crate once, and gives the
// bytes of each file of the list:
// - a text: a page (`player-page`: the built page with its slots filled), the site list
//   (`site-<hash>.json`), the manifest of the bundle of a video (`<video>/aula-bundle-<hash>.json`), its
//   narration script (`<video>/script-<hash>.json`, not in a prebuilt site) and `llms.txt`;
// - a copy: a file of the web app (packages/aula-player, built into web/site/, with the license
//   texts of the packages that its build inlines and the notices of its wasm and data files), or
//   an imported file of a scene (`<video>/media/<path>-<hash>.<ext>`: clips, pictures and fonts,
//   `import logo from "./logo.svg"`, in the bundle of each video that imports it; a prebuilt site has only the files
//   of the `embed` items);
// - a hosted file (`aula-cdn/<key>`, only with `--copy-cdn`):
//   the files of the voices of the site and, with no `--prebuilt`, the stems of the music beds, from the CLI's asset
//   cache;
// - a file of the mix step (`aula-mix/<hash>`, only with `--prebuilt`): the final sound of a chapter by one of the
//   prebuilt voices of its video, or the times of a video by one of them (mix.ts);
// - a file of the code of a video (`<video>/code/`, not in a prebuilt site): the text that the crate made from the files of
//   the `RepositoryBundle` that the video loads (split at each `import()`, ADR 16): each file, its
//   source map, and the module of each package that the player provides.
// The name of each file that the crate makes, and of each imported file, has the hash of its bytes.

import path from "node:path";
import { fileURLToPath } from "node:url";

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import {
  type BuildMetadata,
  CONTRACT,
  type BuildWarning,
  type Finding,
  HOST_FILE,
  PLAYER_FOLDER,
  type Snapshot,
} from "aula-engine/contract";
import { Parsers as ContractParsers } from "aula-engine/parsers";
import { drewFormula, type NarrationLanguage } from "@beff/aula";
import {
  estimateNarration,
  fault,
  isAssetFile,
  parseJson,
  type Diagnostic,
  getEngineMemoized,
  Problems,
  type ScriptCue,
  type SiteHost,
  videoScript,
  wrongArgument,
  type AssetsCapability,
  type RunStorageCapability,
  type SceneFile,
} from "aula-engine";
import {
  type EsbuildCapability,
  firstParagraph,
  type LoadedRepository,
  siteCode,
  type RepositoryBundle,
  type LocalVideo,
} from "aula-project";
import type { Formulas, SiteBuilt, SiteContent, SiteFiles, SiteSource, SiteSourceVideo } from "aula-engine/site";
import type { SiteCapability } from "aula-project/program";
import type { NarratorCapability } from "aula-voice";

import type {
  DrawCapability,
  EnvCapability,
  HostedFilesCapability,
  RepositoryModulesCapability,
} from "./capabilities.ts";
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import type { FsCapability } from "aula-voice/program";
import { diskTree } from "./disk-tree.ts";
import { type CheckFinding, checkRepository, writeScene } from "./commands.ts";
import { listCues, type Listed, narrateSite } from "./cloud-narration.ts";
import { type MixedFiles, mixSite, type SpeechOf } from "./mix.ts";
import { cliVersion, PACKAGE } from "./package.ts";
import { Parsers, type PlayerFiles, type ProvidedModules } from "./parsers.ts";
import { tempFolder } from "./temp.ts";
import { resolveRepositoryProjects } from "./repository-load.ts";

/** What the mix step of `aula build --prebuilt` uses: the sentences of the site, and the folder that gets its files. */
interface MixInputs {
  listed: Listed;
  folder: string;
}

/** The options of `aula build`: absolute folders, the base path (null: none),
 * whether the site has the hosted files (`--copy-cdn`), and what the mix step uses (`--prebuilt`; null: no such step). */
interface BuildArguments {
  folder: string;
  out: string;
  base: string | null | undefined;
  copyCdn?: boolean | null | undefined;
  mix?: MixInputs | null | undefined;
  /** True when `aula build --json-metadata` writes its site into the current folder, which may be
   * the repository. */
  insideRepository?: boolean | null | undefined;
  /** The program that serves the site: absent for a static host. */
  host?: SiteHost | null | undefined;
}

/** A file of a site: its media type, and a function that reads its bytes. A file of `mixed` is read only when it is
 * written: the sounds of a site are large, and the folder of the mix step has all of them then. */
interface SiteFileBytes {
  contentType: string;
  mixed: boolean;
  read: () => Promise<Uint8Array>;
}

/** The files of a site (`siteFiles`) by path (`index.html`, `<video>/media/a/b.png`), how many of
 * them are copies (its media files and its hosted files), and what the site is (`SiteBuilt`). */
interface Site {
  files: ReadonlyMap<string, SiteFileBytes>;
  copied: number;
  built: SiteBuilt;
}

/** The videos of a folder and what its repository gives the site, as `resolveRepositoryProjects` gives
 * them. */
type Resolved = Pick<LoadedRepository, "root" | "title" | "description" | "series"> & {
  projects: LocalVideo[];
  bundle: RepositoryBundle;
  inputs: readonly string[];
  bundled: "all" | readonly string[];
  /** The `cloud` of the repository's `aula.json`: the aula-cloud install of the hosted files. */
  cloud: string | null | undefined;
  /** The `language` of the repository's `aula.json`. */
  language: NarrationLanguage;
};

/** How `siteFiles` makes a site: its base path (null: none), whether the page loads the hosted
 * files from `aula-cdn/<key>` of the site, and what the mix step wrote, with its folder (null: none). */
interface SiteBuildOptions {
  base: string | null | undefined;
  copyCdn: boolean;
  /** The program that serves the site. */
  host: SiteHost;
  mixed: (MixedFiles & { folder: string }) | null | undefined;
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

/** The files of the page, as paths from its folder, each with the URL to read it from. */
async function pageFiles(capabilities: Capabilities<FsCapability>): Promise<Map<string, URL>> {
  if (!capabilities.fs.existsSync(new URL("index.html", PAGE))) {
    fault("the site page is not built", "run `pnpm --filter @beff/aula-player build`");
  }
  const files = await walk(capabilities, PAGE_FOLDER, "");
  return new Map(files.toSorted().map((file) => [file, new URL(file, PAGE)]));
}

/** The module of each package that the player provides (`provided` of `PlayerFiles`): the code of a
 * video bundle imports them. */
async function providedModules(
  capabilities: Capabilities<FsCapability>,
  page: ReadonlyMap<string, URL>,
  { provided }: PlayerFiles,
): Promise<ProvidedModules> {
  const at =
    page.get(`${PLAYER_FOLDER}${provided}`) ??
    fault(`the site page has no ${provided}`, "run `pnpm --filter @beff/aula-player build`");
  const json = parseJson(await capabilities.fs.readFile(at, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.ProvidedModules.safeParse(json.right);
  if (!parsed.success) throw new Error(`${at.href}: ${printErrors(parsed.errors)}`);
  return parsed.data;
}

/** A file of a site made of `content`. */
const text = (content: string) => (): Promise<Uint8Array> => Promise.resolve(new TextEncoder().encode(content));

/** The parts of `project` that draw a formula, in the open aula run. The check of a plain build ran the moves of
 * the chapters, but it drew no frames and no thumbnail, and a formula can be only in some frames
 * (`alwaysRedraw`). So a video with no formula yet draws its chapters here, until one has a formula, and each
 * video draws its thumbnail. The page shows the error of a thumbnail. */
async function formulasOf(
  capabilities: Capabilities<RunStorageCapability>,
  project: LocalVideo,
  cues: readonly ScriptCue[][],
): Promise<Formulas> {
  for (const [index, chapter] of cues.entries()) {
    if (drewFormula(project.id, "chapters")) break;
    project.render(index, estimateNarration(capabilities, chapter, project.language), project.narrator);
  }
  const module = await project.thumbnailModule();
  if (module._tag === "Right") project.thumbnail(module.right);
  return { chapters: drewFormula(project.id, "chapters"), thumbnail: drewFormula(project.id, "thumbnail") };
}

/** The files of the site of `folder` (ADR 04), as the site crate lists them: the page, a
 * page for each video, the site list (`site-<hash>.json`), the bundle of each video and, with the
 * hosted files in the site (`copyCdn`), their copies. */
async function siteFiles(
  capabilities: Capabilities<FsCapability | HostedFilesCapability | RunStorageCapability | SiteCapability>,
  folder: string,
  resolved: Resolved,
  options: SiteBuildOptions,
): Promise<Site> {
  const page = await pageFiles(capabilities);
  const index = await capabilities.fs.readFile(path.join(PAGE_FOLDER, "index.html"), "utf8");
  const { projects, bundle, language } = resolved;
  const tree = diskTree(capabilities, folder);
  const source: SiteSource = {
    root: resolved.root,
    title: resolved.title,
    description: resolved.description,
    language,
    series: resolved.series.map((series) => ({
      id: series.id,
      title: series.title,
      description: series.description,
    })),
  };
  const read = new Map<string, Pick<SiteSourceVideo, "clips" | "formulas" | "script">>();
  for (const project of projects) {
    const script = project.script();
    if (script._tag === "Left") throw new Problems(script.left);
    const cues = script.right.script;
    const clips = project.clips();
    if (clips._tag === "Left") throw new Problems(clips.left);
    const formulas = await formulasOf(capabilities, project, cues);
    read.set(project.id, { clips: clips.right, formulas, script: videoScript(cues) });
  }
  const videos: SiteSourceVideo[] = projects.map((project) => {
    return {
      id: project.id,
      title: project.title,
      series: project.series,
      description: firstParagraph(project),
      chapters: project.chapterPlaces.map((place) => place.file),
      notice: project.notice,
      language: project.language,
      narrator: project.narrator,
      prebuiltVoices: project.prebuiltVoices,
      music: project.music === false ? null : [project.music.track, project.music.seed],
      ...(read.get(project.id) ?? fault(`no script of ${project.id}`)),
      file: project.file,
    };
  });
  // A site with copies of the hosted files has only the voices of `bundle.voices`.
  const bundled = options.copyCdn && resolved.bundled !== "all" ? resolved.bundled : null;
  // The files that the scenes import. A file of a package out of the folder
  // (`node_modules/<name>/…`) is read where the tree finds the package.
  const media = new Map(
    await Promise.all(
      resolved.inputs
        .filter((file) => isAssetFile(file))
        .map(async (file): Promise<[string, Uint8Array]> => [
          file,
          await capabilities.fs.readFile(tree.diskPath(file)),
        ]),
    ),
  );
  const player = await playerNames(capabilities);
  const code = siteCode(bundle, await providedModules(capabilities, page, player));
  const aula = await cliVersion(capabilities);
  const listed = capabilities.site.siteFiles(
    videos,
    source,
    index,
    [...page.keys()],
    {
      base: options.base,
      code,
      bundled,
      localAssets: options.copyCdn,
      cloud: resolved.cloud,
      host: options.host,
      mixed: options.mixed && { files: options.mixed.files, mix: options.mixed.mix },
      dynamicFiles: player.dynamic,
      aula,
    },
    [...media],
  );
  if (listed._tag === "Left") throw new Problems([listed.left]);
  return filesOf(capabilities, listed.right, page, media, options.mixed?.folder);
}

/** The bytes of each file of `listed`: a text and a file of the code are texts of the site crate, a copy
 * is a file of the page (`page`) or of the repository (`media`, the bytes that gave its name), a
 * hosted file comes from its host through the asset cache, and a file of the mix step is in the folder
 * `mixed`. */
function filesOf(
  capabilities: Capabilities<FsCapability | HostedFilesCapability>,
  { files: listed, code, copied, built }: SiteFiles,
  page: ReadonlyMap<string, URL>,
  media: ReadonlyMap<string, Uint8Array>,
  mixed: string | null | undefined,
): Site {
  const codeOf = new Map(code);
  const read = (content: SiteContent): (() => Promise<Uint8Array>) => {
    if (content.tag === "text") return text(content.val);
    if (content.tag === "code") {
      return text(codeOf.get(content.val) ?? fault(`no file ${content.val} in the code`));
    }
    if (content.tag === "mixed") {
      const from = path.join(mixed ?? fault("no folder of the mix step"), content.val);
      return () => capabilities.fs.readFile(from);
    }
    if (content.tag === "copy") {
      const { source, file } = content.val;
      if (source === "repository") {
        const bytes = media.get(file) ?? fault(`no bytes of ${file}`);
        return () => Promise.resolve(bytes);
      }
      const from = page.get(file) ?? fault(`no file ${file} in the site page`);
      return () => capabilities.fs.readFile(from);
    }
    const hosted = content.val;
    return async () => {
      const [bytes] = await capabilities.hostedFiles([hosted]);
      return bytes ?? fault(`no bytes of ${hosted.url}`);
    };
  };
  const files: Map<string, SiteFileBytes> = new Map(
    listed.map((file) => [
      file.path,
      { contentType: file.contentType, mixed: file.content.tag === "mixed", read: read(file.content) },
    ]),
  );
  return { files, copied, built };
}

/** The narration step and the mix step of `projects` (`mix.listed` has their sentences): what the mix step wrote into
 * `mix.folder`. The narrator of the CLI keeps the speech, so the mix step gets it from there. */
async function narrateAndMix(
  capabilities: Capabilities<
    AssetsCapability | FsCapability | LogCapability | NarratorCapability | RunStorageCapability
  >,
  { listed, folder }: MixInputs,
  projects: readonly LocalVideo[],
): Promise<MixedFiles & { folder: string }> {
  await narrateSite(capabilities, listed);
  const kept: SpeechOf = (voice, language) => {
    const narrator = capabilities.narrator.of(voice, language);
    return (sentence) => narrator.speak(sentence);
  };
  return { ...(await mixSite(capabilities, projects, kept, folder)), folder };
}

/** `aula build`: writes the files of the site of the folder (`siteFiles`) into `out`: what the
 * written site is. When a chapter of any video fails, it writes nothing: it prints the
 * diagnostics of every failed chapter on stderr, and the result is null. */
async function writeSite(
  capabilities: Capabilities<
    | AssetsCapability
    | RunStorageCapability
    | FsCapability
    | HostedFilesCapability
    | LogCapability
    | NarratorCapability
    | EsbuildCapability
    | RepositoryModulesCapability
    | SiteCapability
  >,
  options: BuildArguments,
): Promise<SiteBuilt | null | undefined> {
  const { folder, out, base, copyCdn: copyCdnValue = false } = options;
  const copyCdn = copyCdnValue ?? false;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give the folder of an aula.json");
  }
  const engine = await getEngineMemoized(capabilities);
  if (options.insideRepository !== true) {
    const apart = capabilities.site.siteOut(folder, out);
    if (apart._tag === "Left") throw new Problems([apart.left]);
  }
  const resolved = await resolveRepositoryProjects(capabilities, folder);
  if (resolved._tag === "Left") throw new Problems(resolved.left);
  const { projects } = resolved.right;
  // A build does not finish with a chapter that fails: no file is written.
  const failed = scriptProblems(projects);
  if (failed.length > 0) {
    const problems = engine.engine.renderDiagnostics(failed);
    if (problems !== "") capabilities.log.err(problems.trimEnd());
    return null;
  }
  // The final sounds and the bytes of each file, before the old site goes: a sentence that cannot be spoken, or a file
  // that cannot be read, stops the command with the old site in place.
  const { files, copied, built } = await siteFiles(capabilities, folder, resolved.right, {
    base,
    copyCdn,
    host: options.host ?? { tag: "static-host" },
    mixed: options.mix && (await narrateAndMix(capabilities, options.mix, projects)),
  });
  const ready = new Map(
    await Promise.all(
      [...files]
        .filter(([, { mixed }]) => !mixed)
        .map(async ([file, { read }]): Promise<[string, Uint8Array]> => [file, await read()]),
    ),
  );

  await capabilities.fs.mkdir(out, { recursive: true });
  // The files of the earlier run, then each parent of theirs that is empty, deepest first.
  const earlier = capabilities.site.earlierFiles(out);
  if (earlier._tag === "Left") throw new Problems([earlier.left]);
  const removal = earlier.right;
  const inOut = (file: string): string => path.join(out, ...file.split("/"));
  for (const file of removal.files) await capabilities.fs.rm(inOut(file), { force: true });
  for (const parent of removal.folders) {
    const at = inOut(parent);
    if (capabilities.fs.existsSync(at) && (await capabilities.fs.readdir(at)).length === 0) {
      await capabilities.fs.rm(at, { recursive: true });
    }
  }
  let bytes = 0;
  for (const [file, { read }] of files) {
    const data = ready.get(file) ?? (await read());
    const to = path.join(out, ...file.split("/"));
    await capabilities.fs.mkdir(path.dirname(to), { recursive: true });
    await capabilities.fs.writeFile(to, data);
    bytes += data.length;
  }
  capabilities.log.out(capabilities.site.siteLine(out, projects.length, copied, bytes));
  return built;
}

/** The options of `aula build <out>` from the command line: the site, and the optional cloud
 * options. Each cloud option is independent of the others. */
export interface BuildOptions extends Omit<BuildArguments, "mix"> {
  readonly prebuilt: boolean;
  readonly jsonMetadata?: string | null | undefined;
  readonly thumbnails?: string | null | undefined;
}

/** What `runBuild` uses. */
type BuildCapabilities = Capabilities<
  | AssetsCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FsCapability
  | HostedFilesCapability
  | LogCapability
  | NarratorCapability
  | EsbuildCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | SiteCapability
>;

/** The names of the files of the player that the build of the page wrote (`.player.json`). */
async function playerNames(capabilities: Capabilities<FsCapability>): Promise<PlayerFiles> {
  const at = new URL(".player.json", PAGE);
  const json = parseJson(await capabilities.fs.readFile(at, "utf8"));
  if (json._tag === "Left") throw json.left;
  const parsed = Parsers.PlayerFiles.safeParse(json.right);
  if (!parsed.success) throw new Error(`${at.href}: ${printErrors(parsed.errors)}`);
  return parsed.data;
}

/** Reads the JSON snapshot file that the check wrote, or gives a defect of aula. */
async function readSnapshot(capabilities: Capabilities<FsCapability>, file: string): Promise<Snapshot> {
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") fault(`the snapshot of the check is not JSON: ${json.left.message}`, "report it");
  const parsed = ContractParsers.Snapshot.safeParse(json.right);
  if (!parsed.success) fault(`the snapshot of the check is not one: ${printErrors(parsed.errors)}`, "report it");
  return parsed.data;
}

/** The errors of the check as the metadata file writes them. */
const buildErrors = (findings: readonly CheckFinding[]): Finding[] =>
  findings
    .filter(({ severity }) => severity === "error")
    .map(({ video, chapter, message, fix }) => ({ video, chapterNumber: chapter, message, fix }));

/** The warnings of the check as the metadata file writes them. */
const buildWarnings = (findings: readonly CheckFinding[]): BuildWarning[] =>
  findings
    .filter(({ severity }) => severity === "warning")
    .map(({ video, chapter, message, fix, rule }) => ({
      video,
      chapterNumber: chapter,
      message,
      fix,
      rule: rule ?? fault(`the warning "${message}" has no rule`, "report it"),
    }));

/** Writes the metadata file of the contract. */
async function writeMetadata(
  capabilities: Capabilities<FsCapability>,
  file: string,
  metadata: BuildMetadata,
): Promise<void> {
  await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
  await capabilities.fs.writeFile(file, `${JSON.stringify(metadata)}\n`);
}

/** `aula build <out>`: checks the repository, then writes the site. Each cloud option adds one
 * step. Without them, the command works as a plain site. With `--json-metadata`, a check error
 * or a thumbnail that cannot be drawn writes `result: "failed"` and the command is still true. */
export async function runBuild(capabilities: BuildCapabilities, cwd: string, options: BuildOptions): Promise<boolean> {
  const aula = await cliVersion(capabilities);
  const jsonMetadata = options.jsonMetadata;
  const thumbnails = options.thumbnails;
  const wantScenes = jsonMetadata != null || thumbnails != null;
  await using work = await tempFolder(capabilities, path.join(capabilities.env.temp, "aula-site-"));
  const headSnapshot = wantScenes && jsonMetadata != null ? path.join(work.path, "snapshot.json") : null;
  const scenes = new Map<string, SceneFile>();
  const findings: CheckFinding[] = [];
  const elapsed = (start: number): number => Math.max(0, Math.round(capabilities.clock.now() - start));

  let start = capabilities.clock.now();
  const ok = await checkRepository(
    capabilities,
    cwd,
    options.folder,
    [],
    false,
    undefined,
    !wantScenes,
    headSnapshot,
    jsonMetadata == null ? undefined : findings,
    wantScenes ? scenes : undefined,
    options.prebuilt,
  );
  const check = elapsed(start);
  const warnings = buildWarnings(findings);
  const fail = async (errors: readonly Finding[]): Promise<boolean> => {
    if (jsonMetadata == null) return false;
    await writeMetadata(capabilities, jsonMetadata, {
      contract: CONTRACT,
      aula,
      result: "failed",
      errors,
      warnings,
      times: { check },
    });
    return true;
  };
  if (!ok) return fail(buildErrors(findings));

  start = capabilities.clock.now();
  const listed = options.prebuilt || jsonMetadata != null ? await listCues(capabilities, cwd, options.folder) : null;
  const built = await writeSite(capabilities, {
    ...options,
    mix: options.prebuilt && listed != null ? { listed, folder: path.join(work.path, "mix") } : null,
    insideRepository: jsonMetadata != null,
    host: jsonMetadata == null ? null : { tag: "cloud", val: HOST_FILE },
  });
  if (built == null) {
    if (jsonMetadata != null)
      return fail([{ video: null, chapterNumber: null, message: "the site failed", fix: null }]);
    return false;
  }

  const thumbnailPaths = new Map<string, string>();
  if (thumbnails != null) {
    await capabilities.fs.mkdir(thumbnails, { recursive: true });
    for (const video of built.videos) {
      const scene = scenes.get(video.id);
      if (scene == null) {
        const missing: Finding = {
          video: video.id,
          chapterNumber: null,
          message: `the thumbnail of ${video.id} cannot be drawn`,
          fix: "fix the thumbnail of the video",
        };
        if (jsonMetadata != null) return fail([missing]);
        capabilities.log.err(missing.message);
        return false;
      }
      const file = path.join(thumbnails, `${video.id}.png`);
      const drawn = path.join(work.path, `${video.id}.scene`);
      await writeScene(capabilities, drawn, scene);
      await capabilities.fs.writeFile(file, await capabilities.draw.firstFrame(drawn));
      thumbnailPaths.set(video.id, file);
    }
  }

  if (jsonMetadata != null && listed != null) {
    const snapshot = await readSnapshot(capabilities, headSnapshot ?? fault("no snapshot of the check", "report it"));
    const { cacheNumbers, cues, language, picks } = listed;
    const metadata: BuildMetadata = {
      contract: CONTRACT,
      aula,
      result: "built",
      warnings,
      times: {
        check,
        site: elapsed(start),
      },
      site: {
        root: built.root,
        series: built.series.map(({ id, title, description, videos }) => ({
          id,
          title,
          description: description == null ? null : description,
          videos,
        })),
      },
      videos: built.videos.map(({ id, title, description, chapters, page }) => ({
        id,
        title,
        description: description == null ? null : description,
        chapters,
        page,
        ...(picks.get(id) ?? fault(`no narrator of ${id}`)),
        thumbnail: thumbnailPaths.get(id) == null ? null : thumbnailPaths.get(id),
      })),
      language,
      cacheNumbers,
      cues,
      snapshot,
    };
    await writeMetadata(capabilities, jsonMetadata, metadata);
  }
  return true;
}
