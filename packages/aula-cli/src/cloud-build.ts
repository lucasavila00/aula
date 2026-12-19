// `aula cloud-build --contract 1 --narration <url> --base <base site folder> --out <folder>`: the
// whole build of a root for aula-cloud, as contract 1 of @beff/aula-method describes it. It runs
// in one process what `aula check`, `aula narrate`, `aula site` and `aula diff` do, and writes:
// - `<folder>/site/`: the site, with the cloud voice (`<meta name="aula-voice">` in each page, its
//   `aula-cloud-voice.json`, and each finished cue that the build made at `aula-cue/<hash>`);
// - `<folder>/result.json`: the contract, the errors of the check, the snapshot videos, the
//   changes from the base and the time of each phase.
// A failed check is not a failed command: its errors go into result.json and the command exits 0.
// Only a defect of this command, or a wrong argument, stops it with an error.

import path from "node:path";

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";
import {
  type CloudBuildError,
  type CloudBuildResult,
  type CloudVoiceJson,
  type Diff,
  Parsers as CloudParsers,
  type Snapshot,
  type SnapshotVideoEntry,
} from "aula-cloud-core";
import {
  type AssetsCapability,
  fault,
  getEngineMemoized,
  parseJson,
  planned,
  type RunStorageCapability,
  wrongArgument,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";

import type { EnvCapability, HostedFilesCapability } from "./capabilities.ts";
import { type CheckError, checkRepository } from "./commands.ts";
import { narrateCloudCues, type CloudNarration } from "./cloud-narration.ts";
import { cliVersion, PACKAGE } from "./package.ts";
import { site } from "./site.ts";
import { tempFolder } from "./temp.ts";

/** The contract numbers that this aula can write, in order: `aula cloud-build --contracts` prints
 * them one for each line. */
export const CLOUD_CONTRACTS: readonly number[] = [1];

/** The options of `aula cloud-build`, from `cloudBuildOptions` of run.ts. */
export interface CloudBuildOptions {
  readonly contracts: boolean;
  readonly contract: number | null | undefined;
  readonly narration: string | null | undefined;
  readonly base: string | null | undefined;
  readonly out: string | null | undefined;
}

/** What `cloud-build` uses. */
type CloudBuildCapabilities = Capabilities<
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

/** Reads a JSON file of the base folder, or gives a `wrong-argument` when it does not parse. */
async function readBaseJson(capabilities: Capabilities<FsCapability>, file: string, what: string): Promise<unknown> {
  const json = parseJson(await capabilities.fs.readFile(file, "utf8"));
  if (json._tag === "Left") throw wrongArgument(`${file}: ${json.left.message}`, what);
  return json.right;
}

/** The result.json of the base cloud-build in `base` (or its parent when `base` is a site folder),
 * with the site folder that has its video bundles, or none when no result file is there. */
async function baseResultOf(
  capabilities: Capabilities<FsCapability>,
  base: string,
): Promise<{ result: CloudBuildResult; site: string } | null | undefined> {
  const candidates = [
    { file: path.join(base, "result.json"), site: path.join(base, "site") },
    ...(path.basename(base) === "site" ? [{ file: path.join(base, "..", "result.json"), site: base }] : []),
  ];
  for (const candidate of candidates) {
    if (!capabilities.fs.existsSync(candidate.file)) continue;
    const value = await readBaseJson(
      capabilities,
      candidate.file,
      "give the output folder of the base aula cloud-build, or its site",
    );
    const parsed = CloudParsers.CloudBuildResult.safeParse(value);
    if (!parsed.success) {
      throw wrongArgument(
        `${candidate.file}: ${printErrors(parsed.errors)}`,
        "give the output folder of the base aula cloud-build, or its site",
      );
    }
    return { result: parsed.data, site: candidate.site };
  }
  return undefined;
}

/** The aula version of the bundles of the site folder `site` (from the first aula-bundle.json), or
 * none when the folder has no bundle. */
async function aulaOfSite(
  capabilities: Capabilities<FsCapability>,
  folder: string,
): Promise<string | null | undefined> {
  if (!capabilities.fs.existsSync(folder)) return undefined;
  for (const entry of await capabilities.fs.readdir(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifest = path.join(folder, entry.name, "aula-bundle.json");
    if (!capabilities.fs.existsSync(manifest)) continue;
    const value = await readBaseJson(capabilities, manifest, "give the site folder of the base build");
    const aula = Reflect.get(Object(value), "aula");
    return typeof aula === "string" ? aula : undefined;
  }
  return undefined;
}

/** The snapshot JSON text of the base site folder `base`, or none when no base is given. The base
 * may be the output folder of an earlier `aula cloud-build` (with its result.json), its site
 * folder, a snapshot file in a folder (`snapshot.json` or `base.json`), or a repository folder that
 * is checked to make its snapshot. */
async function baseSnapshotOf(
  capabilities: Capabilities<
    AssetsCapability | ClockCapability | FsCapability | LogCapability | NarratorCapability | RunStorageCapability
  >,
  cwd: string,
  base: string | null | undefined,
  work: string,
  headAula: string,
): Promise<string | null | undefined> {
  if (base == null) return undefined;
  const result = await baseResultOf(capabilities, base);
  if (result != null) {
    if (result.result.errors.length > 0 || result.result.videos.length === 0) {
      throw wrongArgument(
        `${base} has no passing base snapshot`,
        "give the output folder of a passing base aula cloud-build, or a folder with its snapshot",
      );
    }
    const aula = (await aulaOfSite(capabilities, result.site)) ?? headAula;
    const snapshot: Snapshot = { aula, videos: result.result.videos };
    return JSON.stringify(snapshot);
  }
  for (const name of ["snapshot.json", "base.json"]) {
    const file = path.join(base, name);
    if (!capabilities.fs.existsSync(file)) continue;
    const value = await readBaseJson(
      capabilities,
      file,
      "give the folder of the base aula cloud-build, its site, or a folder with snapshot.json",
    );
    const parsed = CloudParsers.Snapshot.safeParse(value);
    if (!parsed.success) {
      throw wrongArgument(
        `${file}: ${printErrors(parsed.errors)}`,
        "give a snapshot written by `aula check --snapshot`",
      );
    }
    return JSON.stringify(parsed.data);
  }
  if (capabilities.fs.existsSync(path.join(base, "aula.json"))) {
    const snapshot = path.join(work, "base-snapshot.json");
    const errors: CheckError[] = [];
    const ok = await checkRepository(capabilities, cwd, base, [], false, false, undefined, undefined, snapshot, errors);
    if (!ok) {
      throw wrongArgument(
        `${base} is not a passing base site`,
        "fix the errors of the base site, or give the output folder of a passing base cloud-build",
      );
    }
    return await capabilities.fs.readFile(snapshot, "utf8");
  }
  throw wrongArgument(
    `${base} is not a folder of a base site, snapshot or cloud-build output`,
    "give the folder of the base cloud-build output, its site, a folder with snapshot.json, or a base repository",
  );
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

/** Adds the cloud voice to the site in `siteOut`: the meta tag in each HTML page, the voice and
 * cue hashes in `aula-cloud-voice.json`, and each finished cue that the build made at
 * `aula-cue/<hash>`. */
async function markCloudSite(
  capabilities: Capabilities<FsCapability>,
  siteOut: string,
  narration: CloudNarration,
): Promise<void> {
  const meta = '<meta name="aula-voice" content="cloud/voice">';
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

/** `aula cloud-build`: the whole cloud build of the repository in `folder`, as contract 1. With
 * `--contracts`, prints the contracts and writes nothing. Gives true when the command ended well:
 * a failed check writes its errors to result.json and is still true. */
export async function cloudBuild(
  capabilities: CloudBuildCapabilities,
  cwd: string,
  folder: string,
  options: CloudBuildOptions,
): Promise<boolean> {
  if (options.contracts) {
    capabilities.log.out(CLOUD_CONTRACTS.join("\n"));
    return true;
  }
  const contract = options.contract;
  if (contract == null) {
    throw wrongArgument(
      "aula cloud-build needs --contract <n>",
      "give --contracts to list the contract numbers that this aula can write",
    );
  }
  if (!CLOUD_CONTRACTS.includes(contract)) {
    throw wrongArgument(
      `this aula does not write contract ${String(contract)}`,
      `run \`aula cloud-build --contracts\` for the numbers this aula writes: ${CLOUD_CONTRACTS.join(", ")}`,
    );
  }
  const narrationUrl = options.narration;
  if (narrationUrl == null) {
    throw wrongArgument("aula cloud-build needs --narration <url>", "give the narration service of the build");
  }
  const out = options.out;
  if (out == null) {
    throw wrongArgument("aula cloud-build needs --out <folder>", "give the folder of the site and result.json");
  }
  const base = options.base;
  if (base != null) {
    if (!capabilities.fs.existsSync(base) || !(await capabilities.fs.stat(base)).isDirectory()) {
      throw wrongArgument(`${base} is not a folder`, "give the folder of the base site");
    }
  }
  const engine = await getEngineMemoized(capabilities);
  const headAula = await cliVersion(capabilities, PACKAGE);
  const siteOut = path.join(out, "site");
  const resultFile = path.join(out, "result.json");
  await capabilities.fs.mkdir(out, { recursive: true });
  await using work = await tempFolder(capabilities, path.join(capabilities.env.temp, "aula-cloud-build-"));
  const headSnapshot = path.join(work.path, "head.json");
  const errors: CheckError[] = [];
  const times = { check: 0, narration: 0, site: 0, diff: 0 };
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
  const checks: CloudBuildError[] = errors.map(({ video, chapter, message, fix }) => ({
    video,
    chapter: chapter == null ? null : chapter,
    message,
    fix: fix == null ? null : fix,
  }));

  let videos: readonly SnapshotVideoEntry[] = [];
  let changes: Diff | null | undefined = null;
  if (ok) {
    const headValue = await readBaseJson(capabilities, headSnapshot, "report it");
    const parsedHead = CloudParsers.Snapshot.safeParse(headValue);
    if (!parsedHead.success)
      fault(`the snapshot of the check is not one: ${printErrors(parsedHead.errors)}`, "report it");
    const head = parsedHead.data;
    videos = head.videos;
    const headText = JSON.stringify(head);

    start = capabilities.clock.now();
    const narration = await narrateCloudCues(capabilities, cwd, folder, narrationUrl);
    times.narration = elapsed(start);

    start = capabilities.clock.now();
    const wrote = await site(capabilities, {
      folder,
      out: siteOut,
      base: null,
      includeDrafts: false,
      copyAssets: false,
    });
    if (!wrote) fault("the site of a passing check failed", "report it");
    await markCloudSite(capabilities, siteOut, narration);
    times.site = elapsed(start);

    start = capabilities.clock.now();
    const baseText = await baseSnapshotOf(capabilities, cwd, base, work.path, headAula);
    const diffText = planned(capabilities, () => engine.engine.diffSnapshots(baseText, headText));
    const diffValue = parseJson(diffText);
    if (diffValue._tag === "Left") throw diffValue.left;
    const parsedDiff = CloudParsers.Diff.safeParse(diffValue.right);
    if (!parsedDiff.success) {
      fault(`the changes of the build are not a diff: ${printErrors(parsedDiff.errors)}`, "report it");
    }
    changes = parsedDiff.data;
    times.diff = elapsed(start);
  }

  const result: CloudBuildResult = {
    contract,
    errors: checks,
    videos,
    changes,
    times,
  };
  await capabilities.fs.writeFile(resultFile, `${JSON.stringify(result)}\n`);
  return true;
}
