// `aula build --json-metadata <file> --narration <url>`: the whole build of a repository for
// aula-cloud, as contract 1 of @beff/aula-method describes it. It runs in one process what `aula
// check`, `aula narrate` and `aula site` do, and writes:
// - `dist/`: the site, with the player files and, with `--narration`, the cloud voice (the meta
//   tag in each HTML page, `aula-cloud-voice.json` and each finished cue that the build made at
//   `aula-cue/<hash>`);
// - the metadata file, with `--json-metadata`: the contract number, the errors of the check, the
//   ids of the videos, the snapshot of the check and the time of each phase.
// A check error is not a failed command: the metadata has the errors, no site is written, and the
// command exits 0. Only a defect of this command, or a wrong argument, stops it with an error.

import path from "node:path";

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";
import {
  type AulaBuildError,
  type AulaBuildJson,
  CONTRACT,
  Parsers as CloudParsers,
  type CloudVoiceJson,
  type Snapshot,
  type SnapshotVideoEntry,
} from "aula-cloud-core";
import { type AssetsCapability, fault, parseJson, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";

import type { EnvCapability, HostedFilesCapability } from "./capabilities.ts";
import { type CheckError, checkRepository } from "./commands.ts";
import { narrateCloudCues, type CloudNarration } from "./cloud-narration.ts";
import { site } from "./site.ts";
import { tempFolder } from "./temp.ts";

/** The folder of the site that `aula build` writes, from `cwd`. */
const SITE_FOLDER = "dist";

/** The options of `aula build`, from `buildOptions` of run.ts. */
export interface BuildOptions {
  readonly jsonMetadata: string | null | undefined;
  readonly narration: string | null | undefined;
}

/** What `aula build` uses. */
type BuildCapabilities = Capabilities<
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

/** Reads the JSON snapshot file that the check wrote, or gives a defect of aula. */
async function readSnapshot(capabilities: Capabilities<FsCapability>, file: string): Promise<Snapshot> {
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") fault(`the snapshot of the check is not JSON: ${json.left.message}`, "report it");
  const parsed = CloudParsers.Snapshot.safeParse(json.right);
  if (!parsed.success) fault(`the snapshot of the check is not one: ${printErrors(parsed.errors)}`, "report it");
  return parsed.data;
}

/** The HTML files under `folder`, as paths from it with `/`. */
async function htmlFiles(capabilities: Capabilities<FsCapability>, folder: string, from: string): Promise<string[]> {
  const found: string[] = [];
  const entries = await capabilities.fs.readdir(from === "" ? folder : path.join(folder, from), {
    withFileTypes: true,
  });
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const at = from === "" ? entry.name : `${from}/${entry.name}`;
    if (entry.isDirectory()) found.push(...(await htmlFiles(capabilities, folder, at)));
    else if (entry.isFile() && entry.name.endsWith(".html")) found.push(at);
  }
  return found;
}

/** Adds the cloud voice to the site in `siteOut`: the meta tags in each HTML page (the voice, and
 * the voice that the page recommends), the voice and
 * cue hashes in `aula-cloud-voice.json`, and each finished cue that the build made at
 * `aula-cue/<hash>`. */
async function markCloudSite(
  capabilities: Capabilities<FsCapability>,
  siteOut: string,
  narration: CloudNarration,
): Promise<void> {
  const meta =
    '<meta name="aula-voice" content="cloud/voice">\n    <meta name="aula-recommended-voice" content="cloud/voice">';
  for (const file of await htmlFiles(capabilities, siteOut, "")) {
    const at = path.join(siteOut, ...file.split("/"));
    const html = await capabilities.fs.readFile(at, "utf8");
    if (html.includes('name="aula-voice"')) continue;
    const marked = html.replace(/<head[^>]*>/i, (tag) => `${tag}\n    ${meta}`);
    if (marked === html) fault(`the page ${file} has no <head>`, "report it");
    await capabilities.fs.writeFile(at, marked);
  }
  const cloud: CloudVoiceJson = {
    voice: narration.voice,
    build: narration.build,
    cues: [...narration.cues],
  };
  await capabilities.fs.writeFile(path.join(siteOut, "aula-cloud-voice.json"), `${JSON.stringify(cloud)}\n`);
  const cues = path.join(siteOut, "aula-cue");
  await capabilities.fs.rm(cues, { recursive: true, force: true });
  if (narration.made.size > 0) await capabilities.fs.mkdir(cues, { recursive: true });
  for (const [hash, bytes] of [...narration.made.entries()].toSorted(([a], [b]) => a.localeCompare(b))) {
    await capabilities.fs.writeFile(path.join(cues, hash), bytes);
  }
}

/** `aula build`: checks the repository in `folder`, with `--narration` narrates the cloud voice and
 * makes the site with its cloud files, writes the site into `dist/` of `cwd`, and with
 * `--json-metadata` writes the metadata file of contract 1. Gives true when the command ended
 * well: a failed check writes its errors to the metadata file and is still true. */
export async function build(
  capabilities: BuildCapabilities,
  cwd: string,
  folder: string,
  options: BuildOptions,
): Promise<boolean> {
  const metadataFile = options.jsonMetadata == null ? null : path.resolve(cwd, options.jsonMetadata);
  const narrationUrl = options.narration;
  const siteOut = path.resolve(cwd, SITE_FOLDER);
  await using work = await tempFolder(capabilities, path.join(capabilities.env.temp, "aula-build-"));
  const headSnapshot = path.join(work.path, "snapshot.json");
  const errors: CheckError[] = [];
  const times = { check: 0, narration: 0, site: 0 };
  const elapsed = (start: number): number => Math.max(0, Math.round(capabilities.clock.now() - start));

  let start = capabilities.clock.now();
  const ok = await checkRepository(
    capabilities,
    cwd,
    folder,
    [],
    false,
    false,
    undefined,
    undefined,
    headSnapshot,
    errors,
  );
  times.check = elapsed(start);
  const checks: AulaBuildError[] = errors.map(({ video, chapter, message, fix }) => ({
    video,
    chapter: chapter == null ? null : chapter,
    message,
    fix: fix == null ? null : fix,
  }));

  let snapshot: Snapshot | null | undefined = null;
  let videos: readonly string[] = [];
  if (ok) {
    const made = await readSnapshot(capabilities, headSnapshot);
    snapshot = made;
    videos = made.videos.map((video: SnapshotVideoEntry) => video.id);

    let narration: CloudNarration | null | undefined = null;
    if (narrationUrl != null) {
      start = capabilities.clock.now();
      narration = await narrateCloudCues(capabilities, cwd, folder, narrationUrl);
      times.narration = elapsed(start);
    }

    start = capabilities.clock.now();
    const wrote = await site(capabilities, {
      folder,
      out: siteOut,
      base: null,
      includeDrafts: false,
      copyAssets: false,
      insideRepository: true,
    });
    if (!wrote) fault("the site of a passing check failed", "report it");
    if (narration != null) await markCloudSite(capabilities, siteOut, narration);
    else {
      await capabilities.fs.rm(path.join(siteOut, "aula-cloud-voice.json"), { force: true });
      await capabilities.fs.rm(path.join(siteOut, "aula-cue"), { recursive: true, force: true });
    }
    times.site = elapsed(start);
  }

  if (metadataFile != null) {
    const metadata: AulaBuildJson = {
      contract: CONTRACT,
      errors: checks,
      videos,
      snapshot,
      times,
    };
    await capabilities.fs.mkdir(path.dirname(metadataFile), { recursive: true });
    await capabilities.fs.writeFile(metadataFile, `${JSON.stringify(metadata)}\n`);
  }
  return true;
}
