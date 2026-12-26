// The files of a site (ADR 04): `siteFiles` makes the map from each path of a site to its media type
// and its bytes. `aula build` writes the map to its output folder.
//
// The site crate (crates/aula-site) makes the list (`siteFiles` of `Site`): every path of
// the site, its media type, the HTML of each page (its title, its head and its language) and which hosted files the
// site has. This file reads the built page, the clips and what the repository gives, calls the crate once, and gives the
// bytes of each file of the list:
// - a text: a page (`player-page`: the built page with its slots filled), the site list
//   (`site-<hash>.json`), the manifest of the bundle of a video (`<video>/aula-bundle-<hash>.json`) and `llms.txt`;
// - a copy: a file of the web app (packages/aula-player, built into web/site/, with the license
//   texts of the packages that its build inlines and the notices of its wasm and data files), or
//   a file of an `embed` of a video (`<video>/media/<path>-<hash>.<ext>`);
// - a hosted file (`aula-cdn/<key>`, only with `--copy-cdn`): the weight file of the voice of the browser and the stems of
//   the music, from the asset cache of the CLI;
// - a saved file (`aula-mix/<hash>`, mix.ts): a scene, a picture, the times of a video and, with `--prebuilt`, the final
//   sound of a chapter. A site for a server has none: the server has them.
// No file has code of a video.
// The name of each file that the crate makes, and of each imported file, has the hash of its bytes.

import path from "node:path";
import { fileURLToPath } from "node:url";

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import { type BuildMetadata, CONTRACT, type Finding, HOST_FILE, type Snapshot } from "aula-engine/contract";
import { Parsers as ContractParsers } from "aula-engine/parsers";
import type { NarrationLanguage } from "@beff/aula";
import {
  fault,
  parseJson,
  Problems,
  getEngineMemoized,
  wrongArgument,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import { type BundleCapability, firstParagraph, type LoadedRepository, type LocalVideo } from "aula-project";
import type { SiteBuilt, SiteContent, SiteFiles, SiteHost, SiteSource, SiteSourceVideo } from "aula-engine/site";
import { diskPath, type SiteCapability } from "aula-project/program";
import type { NarratorCapability } from "aula-voice";

import type {
  DrawCapability,
  EnvCapability,
  HostedFilesCapability,
  IsolatesCapability,
  RepositoryModulesCapability,
  TypeCheckCapability,
} from "./capabilities.ts";
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import type { FsCapability } from "aula-voice/program";
import { type CheckFinding, checkRepository, loadFindings, type VideoDraws, writeScene } from "./commands.ts";
import { listCues, type Listed, narrateSite } from "./cloud-narration.ts";
import { browserSpeech, type SavedFiles, saveSite, soundFiles, type SpeechOf, type ThumbnailOf } from "./mix.ts";
import { cliVersion, PACKAGE } from "./package.ts";
import { Parsers, type PlayerFiles } from "./parsers.ts";
import { tempFolder } from "./temp.ts";
import { resolveRepositoryProjects } from "./repository-load.ts";

/** The saved files of a site: the sentences whose final sounds are in files (`--prebuilt`; null: the browser speaks
 * them), and the folder that gets the files. */
interface SaveInputs {
  listed: Listed | null | undefined;
  folder: string;
}

/** The options of `aula build`: absolute folders, the base path (null: none),
 * whether the site has the hosted files (`--copy-cdn`), and what the saved files need (null: the server has them). */
interface BuildArguments {
  folder: string;
  /** The videos of `folder`, and what its repository gives the site. */
  resolved: Resolved;
  out: string;
  base: string | null | undefined;
  copyCdn?: boolean | null | undefined;
  save?: SaveInputs | null | undefined;
  /** What the check of this command drew of each video. */
  drawn: ReadonlyMap<string, VideoDraws>;
  /** True when `aula build --for-server` writes its site into the current folder, which may be
   * the repository. */
  insideRepository?: boolean | null | undefined;
  /** The program that serves the site: absent for a static host. */
  host?: SiteHost | null | undefined;
}

/** A file of a site: its media type, and a function that reads its bytes. A `saved` file is read only when it is
 * written: the scenes and the sounds of a site are large, and their folder has all of them then. */
interface SiteFileBytes {
  contentType: string;
  saved: boolean;
  read: () => Promise<Uint8Array>;
}

/** The files of a site (`siteFiles`) by path (`index.html`, `<video>/media/a/b.png`), and what the site is (`SiteBuilt`). */
interface Site {
  files: ReadonlyMap<string, SiteFileBytes>;
  built: SiteBuilt;
}

/** The videos of a folder and what its repository gives the site, as `resolveRepositoryProjects` gives
 * them. */
type Resolved = Pick<LoadedRepository, "root" | "title" | "description" | "playlists"> & {
  projects: LocalVideo[];
  /** The `cloud` of the repository's `aula.json`: the aula-cloud install of the hosted files. */
  cloud: string | null | undefined;
  /** The `language` of the repository's `aula.json`. */
  language: NarrationLanguage;
};

/** How `siteFiles` makes a site: its base path (null: none), whether the page loads the hosted
 * files from `aula-cdn/<key>` of the site, and the saved files, with their folder (null: none). */
interface SiteBuildOptions {
  base: string | null | undefined;
  copyCdn: boolean;
  /** The program that serves the site. */
  host: SiteHost;
  saved: (SavedFiles & { folder: string }) | null | undefined;
  /** True when the browser speaks the sentences. */
  live: boolean;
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

/** The files of the page, as paths from its folder, each with the URL to read it from. */
async function pageFiles(capabilities: Capabilities<FsCapability>): Promise<Map<string, URL>> {
  if (!capabilities.fs.existsSync(new URL("index.html", PAGE))) {
    fault("the site page is not built", "run `pnpm --filter @beff/aula-player build`");
  }
  const files = await walk(capabilities, PAGE_FOLDER, "");
  return new Map(files.toSorted().map((file) => [file, new URL(file, PAGE)]));
}

/** A file of a site made of `content`. */
const text = (content: string) => (): Promise<Uint8Array> => Promise.resolve(new TextEncoder().encode(content));

/** What the check drew of the video `id`. */
const drawnOf = (drawn: ReadonlyMap<string, VideoDraws>, id: string): VideoDraws =>
  drawn.get(id) ?? fault(`the check did not draw ${id}`, "report it");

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
  const { projects, language } = resolved;
  const source: SiteSource = {
    root: resolved.root,
    title: resolved.title,
    description: resolved.description,
    language,
    playlists: resolved.playlists.map((playlist) => ({
      id: playlist.id,
      title: playlist.title,
      description: playlist.description,
    })),
  };
  const videos: SiteSourceVideo[] = projects.map((project) => {
    const clips = project.clips();
    if (clips._tag === "Left") throw new Problems(clips.left);
    return {
      id: project.id,
      title: project.title,
      playlist: project.playlist,
      description: firstParagraph(project),
      chapters: project.chapterPlaces.length,
      notice: project.notice,
      language: project.language,
      narrator: project.narrator,
      prebuiltVoices: project.prebuiltVoices,
      music: project.music === false ? null : [project.music.track, project.music.seed],
      clips: clips.right,
    };
  });
  // The files of the `embed` items. A file of a package out of the folder
  // (`node_modules/<name>/…`) is read where the tree finds the package.
  const media = new Map(
    await Promise.all(
      [...new Set(videos.flatMap(({ clips }) => clips))].map(async (file): Promise<[string, Uint8Array]> => [
        file,
        await capabilities.fs.readFile(diskPath(capabilities, folder, file)),
      ]),
    ),
  );
  const player = await playerNames(capabilities);
  const aula = await cliVersion(capabilities);
  const listed = capabilities.site.siteFiles(
    videos,
    source,
    index,
    [...page.keys()],
    {
      base: options.base,
      localAssets: options.copyCdn,
      cloud: resolved.cloud,
      host: options.host,
      saved: options.saved && { files: options.saved.files, mix: options.saved.mix },
      live: options.live,
      liveFiles: player.live,
      aula,
    },
    [...media],
  );
  if (listed._tag === "Left") throw new Problems([listed.left]);
  return filesOf(capabilities, listed.right, page, media, options.saved?.folder);
}

/** The bytes of each file of `listed`: a text is of the site crate, a copy
 * is a file of the page (`page`) or of the repository (`media`, the bytes that gave its name), a
 * hosted file comes from its host through the asset cache, and a saved file is in the folder `saved`. */
function filesOf(
  capabilities: Capabilities<FsCapability | HostedFilesCapability>,
  { files: listed, built }: SiteFiles,
  page: ReadonlyMap<string, URL>,
  media: ReadonlyMap<string, Uint8Array>,
  saved: string | null | undefined,
): Site {
  const read = (content: SiteContent): (() => Promise<Uint8Array>) => {
    if (content.tag === "text") return text(content.val);
    if (content.tag === "saved") {
      const from = path.join(saved ?? fault("no folder of the saved files"), content.val);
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
      { contentType: file.contentType, saved: file.content.tag === "saved", read: read(file.content) },
    ]),
  );
  return { files, built };
}

/** The saved files of `projects`, in `folder`. With `listed`, the narration step makes their speech, the narrator of the CLI
 * keeps it, and the final sounds are files. Without, the files have the chapters that the check drew (`drawn`). The check
 * drew each thumbnail too. */
async function saveFiles(
  capabilities: Capabilities<
    AssetsCapability | FsCapability | LogCapability | NarratorCapability | RunStorageCapability
  >,
  { listed, folder }: SaveInputs,
  projects: readonly LocalVideo[],
  drawn: ReadonlyMap<string, VideoDraws>,
): Promise<SavedFiles & { folder: string }> {
  if (listed != null) await narrateSite(capabilities, listed);
  const kept: SpeechOf = (_voice, language) => (sentence) => capabilities.narrator.of(language).speak(sentence);
  const chaptersOf = (id: string) =>
    drawnOf(drawn, id).chapters ?? fault(`the check kept no scene of ${id}`, "report it");
  const voices = listed == null ? browserSpeech(capabilities, chaptersOf) : soundFiles(capabilities, kept);
  const thumbnailOf: ThumbnailOf = ({ id }) => Promise.resolve(drawnOf(drawn, id).thumbnail);
  return { ...(await saveSite(capabilities, projects, voices, thumbnailOf, folder)), folder };
}

/** `aula build`: writes the files of the site of the folder (`siteFiles`) into `out`: what the
 * written site is. */
async function writeSite(
  capabilities: Capabilities<
    | AssetsCapability
    | RunStorageCapability
    | FsCapability
    | HostedFilesCapability
    | LogCapability
    | NarratorCapability
    | SiteCapability
  >,
  options: BuildArguments,
): Promise<SiteBuilt> {
  const { folder, resolved, out, base, drawn, copyCdn: copyCdnValue = false } = options;
  const copyCdn = copyCdnValue ?? false;
  if (!capabilities.fs.existsSync(folder) || !(await capabilities.fs.stat(folder)).isDirectory()) {
    throw wrongArgument(`${folder} is not a folder`, "give the folder of an aula.json");
  }
  if (options.insideRepository !== true) {
    const apart = capabilities.site.siteOut(folder, out);
    if (apart._tag === "Left") throw new Problems([apart.left]);
  }
  // The final sounds and the bytes of each file, before the old site goes: a sentence that cannot be spoken, or a file
  // that cannot be read, stops the command with the old site in place.
  const { save } = options;
  const { files, built } = await siteFiles(capabilities, folder, resolved, {
    base,
    copyCdn,
    host: options.host ?? { tag: "static-host" },
    saved: save && (await saveFiles(capabilities, save, resolved.projects, drawn)),
    live: save != null && save.listed == null,
  });
  const ready = new Map(
    await Promise.all(
      [...files]
        .filter(([, { saved }]) => !saved)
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
  capabilities.log.out(capabilities.site.siteLine(folder, out, resolved.projects.length, files.size, bytes));
  return built;
}

/** The options of `aula build <out>` from the command line: the site, and the optional cloud
 * options. Each cloud option is independent of the others. */
export interface BuildOptions extends Omit<BuildArguments, "drawn" | "save" | "resolved"> {
  readonly prebuilt: boolean;
  /** The metadata file of `--for-server`: the site is then for a server. */
  readonly forServer?: string | null | undefined;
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
  | IsolatesCapability
  | LogCapability
  | NarratorCapability
  | BundleCapability
  | RepositoryModulesCapability
  | RunStorageCapability
  | SiteCapability
  | TypeCheckCapability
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

/** The snapshot of the JSON `snapshot` that the check made, or a defect of aula. */
function readSnapshot(snapshot: string): Snapshot {
  const json = parseJson(snapshot);
  if (json._tag === "Left") fault(`the snapshot of the check is not JSON: ${json.left.message}`, "report it");
  const parsed = ContractParsers.Snapshot.safeParse(json.right);
  if (!parsed.success) fault(`the snapshot of the check is not one: ${printErrors(parsed.errors)}`, "report it");
  return parsed.data;
}

/** The errors or the warnings of the check as the metadata file writes them. */
const findingsOf = (findings: readonly CheckFinding[], severity: CheckFinding["severity"]): Finding[] =>
  findings.filter((one) => one.severity === severity).map(({ finding }) => finding);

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
 * step. Without them, the command works as a plain site. With `--for-server`, a check error writes
 * `result: "failed"` and the command is still true. The check draws each chapter and each thumbnail one time and gives
 * what it drew to the steps after it: only `--prebuilt` draws again, on the speech of its voice (ADR 63). */
export async function runBuild(capabilities: BuildCapabilities, cwd: string, options: BuildOptions): Promise<boolean> {
  const aula = await cliVersion(capabilities);
  const forServer = options.forServer;
  const thumbnails = options.thumbnails;
  await using work = await tempFolder(capabilities, path.join(capabilities.env.temp, "aula-site-"));
  const elapsed = (start: number): number => Math.max(0, Math.round(capabilities.clock.now() - start));

  let start = capabilities.clock.now();
  const found = await checkRepository(capabilities, cwd, {
    folder: options.folder,
    only: [],
    json: false,
    site: forServer == null && thumbnails == null,
    keeps: forServer != null ? "files" : options.prebuilt ? "timeline" : "scene",
    prebuilt: options.prebuilt,
  });
  // With type errors, the command started again: the time is that of the two starts.
  const check = elapsed(capabilities.typeCheck.found == null ? start : 0);
  if (found._tag === "Left") {
    if (forServer == null) throw new Problems(found.left);
    // The output has the errors of a check with a metadata file too: it is the log of a build of aula-cloud.
    const { report } = await getEngineMemoized(capabilities);
    capabilities.log.err(report.renderDiagnostics(found.left).trimEnd());
  }
  const checked = found._tag === "Left" ? { ok: false as const, findings: loadFindings(found.left) } : found.right;
  const fail = async (errors: readonly Finding[]): Promise<boolean> => {
    if (forServer == null) return false;
    await writeMetadata(capabilities, forServer, {
      contract: CONTRACT,
      aula,
      result: "failed",
      errors,
      warnings: findingsOf(checked.findings, "warning"),
      times: { check },
    });
    return true;
  };
  if (!checked.ok) return fail(findingsOf(checked.findings, "error"));
  const { drawn } = checked;

  start = capabilities.clock.now();
  capabilities.log.progress?.("making the site");
  const resolved = await resolveRepositoryProjects(capabilities, "build", options.folder);
  if (resolved._tag === "Left") throw new Problems(resolved.left);
  const { language, projects } = resolved.right;
  const listed = options.prebuilt || forServer != null ? await listCues(capabilities, language, projects) : null;
  const built = await writeSite(capabilities, {
    ...options,
    resolved: resolved.right,
    save: forServer == null ? { listed, folder: path.join(work.path, "saved") } : null,
    drawn,
    insideRepository: forServer != null,
    host: forServer == null ? null : { tag: "cloud", val: HOST_FILE },
  });
  const thumbnailPaths = new Map<string, string>();
  if (thumbnails != null) {
    await capabilities.fs.mkdir(thumbnails, { recursive: true });
    for (const video of built.videos) {
      const file = path.join(thumbnails, `${video.id}.png`);
      const scene = path.join(work.path, `${video.id}.scene`);
      await writeScene(capabilities, scene, drawnOf(drawn, video.id).thumbnail);
      await capabilities.fs.writeFile(file, await capabilities.draw.firstFrame(scene));
      thumbnailPaths.set(video.id, file);
    }
  }

  if (forServer != null && listed != null) {
    const snapshot = readSnapshot(checked.snapshot ?? fault("no snapshot of the check", "report it"));
    const { cacheNumbers, cues, picks } = listed;
    const metadata: BuildMetadata = {
      contract: CONTRACT,
      aula,
      result: "built",
      warnings: findingsOf(checked.findings, "warning"),
      times: {
        check,
        site: elapsed(start),
      },
      site: {
        root: built.root,
        playlists: built.playlists.map(({ id, title, description, videos }) => ({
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
        page: page ?? fault(`no data of the page of ${id}`),
        ...(picks.get(id) ?? fault(`no narrator of ${id}`)),
        thumbnail: thumbnailPaths.get(id) == null ? null : thumbnailPaths.get(id),
      })),
      language,
      cacheNumbers,
      cues,
      snapshot,
    };
    await writeMetadata(capabilities, forServer, metadata);
  }
  return true;
}
