// `aula build --json-metadata <file> --narration <url>`: the whole build of a repository for
// aula-cloud, the build API of contract 1 (reference/build.md of @beff/aula-method). It runs in one
// process:
// 1. `POST <url>/start` with the contract, the version of aula and the language of the repository:
//    the install answers its voice, or refuses the build in one line (a failed command);
// 2. the check of each video (a draft is skipped);
// 3. the narration of each new cue with the voice of the install (cloud-narration.ts);
// 4. the site in `dist/` of the current folder, whose pages name the voice and the host data of
//    the host (`aula-host.json`).
// It writes the metadata file: a union on `result`. A check error is not a failed command: the
// metadata file has `result: "failed"` and the errors, no site is written, and the command exits 0.

import path from "node:path";

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";
import {
  type BuildError,
  type BuildMetadata,
  type CloudLanguage,
  CONTRACT,
  HOST_FILE,
  type NarrationVoice,
  Parsers as CloudParsers,
  type Snapshot,
} from "aula-cloud-core";
import {
  type AssetsCapability,
  fault,
  getCatalogMemoized,
  parseJson,
  type RunStorageCapability,
  settled,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { getDeclaredRepositoryMemoized } from "aula-project/node";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";

import type { EnvCapability, HostedFilesCapability } from "./capabilities.ts";
import { type CheckError, checkRepository } from "./commands.ts";
import { narrateCloudCues, startNarration } from "./cloud-narration.ts";
import { cliVersion, PACKAGE } from "./package.ts";
import { writeSite } from "./site.ts";
import { tempFolder } from "./temp.ts";

/** The folder of the site that `aula build` writes, from `cwd`: a fixed name of the contract. */
const SITE_FOLDER = "dist";
/** The page of the lite player, among the files of the player. */
const LITE = "lite.html";

/** The options of `aula build`, from `buildOptions` of run.ts. */
export interface BuildOptions {
  readonly jsonMetadata: string;
  readonly narration: string;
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

/** `aula build`: starts the narration at the service `options.narration`, checks the repository in
 * `folder`, narrates its cues with the voice of the install, writes the site into `dist/` of `cwd`
 * and the metadata file of contract 1. Gives true when the command ended well: a failed check
 * writes its errors to the metadata file and is still true. */
export async function build(
  capabilities: BuildCapabilities,
  cwd: string,
  folder: string,
  options: BuildOptions,
): Promise<boolean> {
  const aula = await cliVersion(capabilities, PACKAGE);
  const siteOut = path.resolve(cwd, SITE_FOLDER);
  // The first request: a refusal costs no time.
  const voice = await startOf(capabilities, cwd, folder, options.narration, aula);
  await using work = await tempFolder(capabilities, path.join(capabilities.env.temp, "aula-build-"));
  const headSnapshot = path.join(work.path, "snapshot.json");
  const errors: CheckError[] = [];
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
  const check = elapsed(start);
  let metadata: BuildMetadata;
  if (!ok) {
    const checks: BuildError[] = errors.map(({ video, chapter, message, fix }) => ({
      video,
      chapter: chapter == null ? null : chapter,
      message,
      fix: fix == null ? null : fix,
    }));
    metadata = { contract: CONTRACT, aula, result: "failed", errors: checks, times: { check } };
  } else {
    if (voice == null) return fault("the check passed, and the narration did not start", "report it");
    const snapshot = await readSnapshot(capabilities, headSnapshot);

    start = capabilities.clock.now();
    const narration = await narrateCloudCues(capabilities, cwd, folder, options.narration, voice.cueVoice);
    const narrated = elapsed(start);

    start = capabilities.clock.now();
    const written = await writeSite(capabilities, {
      folder,
      out: siteOut,
      base: null,
      includeDrafts: false,
      copyAssets: false,
      insideRepository: true,
      narrator: voice.narrator,
      host: HOST_FILE,
    });
    if (written == null) return fault("the site of a passing check failed", "report it");
    const { built, player } = written;
    if (!player.some((file) => file.path === LITE)) fault(`the player has no ${LITE}`, "report it");
    metadata = {
      contract: CONTRACT,
      aula,
      result: "built",
      times: { check, narration: narrated, site: elapsed(start) },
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
      })),
      player: { files: player, lite: LITE },
      hosted: built.hosted.map(({ key, sha256, bytes }) => ({ key, sha256, bytes })),
      narration: {
        narrator: voice.narrator,
        cueVoice: voice.cueVoice,
        cueBuild: narration.cueBuild,
        cueHashes: narration.cueHashes,
      },
      snapshot,
    };
  }
  await capabilities.fs.mkdir(path.dirname(options.jsonMetadata), { recursive: true });
  await capabilities.fs.writeFile(options.jsonMetadata, `${JSON.stringify(metadata)}\n`);
  return true;
}
