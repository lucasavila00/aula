// The files that the tests read (aula issues #892, #893 and #956): aula-voice's weight file, from
// its release (`voiceWeightsUrl` below), every stem from their host, and the raw model of the pinned release of aula-voice
// (`model.safetensors` and `config.json`) with its ONNX export (`model.onnx`, the reference of
// tts-tests/test/release.test.ts), from the release. The pins (name, size, SHA-256) are the ones
// of @beff/aula-narration (aula-voice.ts and music.ts); only the ONNX export, which aula itself
// does not use, is pinned here.
//
// `fetchAssets` puts them in the asset cache (`<cache>/<sha256>/<file>`), before the tests run: `pnpm test` runs it first
// (fetch-assets.ts), and so does the CI workflow. A kept file with the pinned SHA-256 is not
// downloaded again. A download that fails, or that has another size or SHA-256, is tried again
// after a wait that doubles each time. After the last try, the error names the file.
//
// The tests never download: they pass `noDownload` as the narrator's `fetch`, so a missing file
// is an error that names the file and this command.

import { createHash } from "node:crypto";
import type { existsSync } from "node:fs";
import type * as fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";

import {
  AULA_VOICE_FILES,
  AULA_VOICE_FILES_ES,
  AULA_VOICE_FILES_PT,
  AULA_VOICE_RELEASE_ES,
  AULA_VOICE_RELEASE_PT,
  AULA_VOICE_WEIGHTS,
  AULA_VOICE_WEIGHTS_ES,
  AULA_VOICE_WEIGHTS_PT,
  assetUrl,
  aulaVoiceUrl,
  type ModelFile,
  MUSIC_HOST,
  MUSIC_LIBRARY,
  VOICES,
} from "../aula-narration/src/index.ts";
import { assetCache, cachedAsset } from "../aula-narration/src/node.ts";
import { AULA_VOICE_RELEASE } from "../aula-narration/src/aula-voice.ts";

/** aula's asset cache: the CLI and the tests keep the pinned files here. */
export const ASSETS = assetCache(process.env, os.homedir());

/** The release's ONNX export of the float32 weights (aula-voice, the release of
 * `AULA_VOICE_RELEASE`): the reference of the engine in tts-tests/test/release.test.ts. */
export const AULA_VOICE_ONNX: ModelFile = {
  path: "model.onnx",
  bytes: 34_576_910,
  sha256: "0b57a5bf9b3280101efd6adfe454b626b92b2cdde2cbfc6a33db34d6c190258a",
};

/** The pt-BR release's ONNX export (#1429, `AULA_VOICE_RELEASE_PT`): the reference of the engine
 * in tts-tests/test/release.test.ts for pt-BR. */
export const AULA_VOICE_ONNX_PT: ModelFile = {
  path: "model.onnx",
  bytes: 34_576_910,
  sha256: "979c10773352395359ddaa0206ca4dc132913b30f7bd0e9f3cb30180797a054a",
};

/** The es-419 release's ONNX export (#1418, `AULA_VOICE_RELEASE_ES`): the reference of the
 * engine in tts-tests/test/release.test.ts for es-419. */
export const AULA_VOICE_ONNX_ES: ModelFile = {
  path: "model.onnx",
  bytes: 34_576_910,
  sha256: "dd9d95a5f72a9a69f042f42eda23e647deedc2ae5eebdffad3f7c8db12742e5c",
};

/** One pinned file: where it comes from, where it is kept, its size and its SHA-256. */
export interface Asset {
  url: string;
  file: string;
  bytes: number;
  sha256: string;
}

/** The Phonon voice of the tests. */
export const PHONON_TEST_VOICE = "phonon/maeve";
/** A second Phonon voice (its voice file alone: the model is the same), for a change of voice in
 * the player's tests. */
export const PHONON_SECOND_VOICE = "phonon/hugh";
/** The Phonon voice with the longest name (its voice file alone), for the layout of the settings
 * menu in the player's tests. */
export const PHONON_LONG_NAME_VOICE = "phonon/elodie-rose";

/** The URL of a weight file in the release `models-avw-<sha256 prefix>` of aula-voice: the file the
 * Pages site (`AULA_VOICE_HOST*`) is built from. Taken from the release, not from Pages, because
 * Pages caches a variant of a weight file with an empty body (`content-length: 0`, `max-age: 600`)
 * for minutes at a time — seen 2026-12-14 on the pt-BR and es-419 files, with and without gzip —
 * and every retry of `fetchAsset` then gets that same empty body. The release serves the plain
 * bytes under either encoding, and the pinned SHA-256 gates them either way. */
const voiceWeightsUrl = (file: ModelFile): string =>
  `https://github.com/lucasavila00/aula-voice/releases/download/models-avw-${file.sha256.slice(0, 8)}/${file.path}`;

/** The files that the tests read, kept in the asset cache `cache`. */
export function testAssets(cache: string): Asset[] {
  const asset = (url: string, file: ModelFile): Asset => ({
    url,
    file: cachedAsset(cache, file),
    bytes: file.bytes,
    sha256: file.sha256,
  });
  return [
    ...[AULA_VOICE_FILES.model, AULA_VOICE_FILES.config, AULA_VOICE_ONNX].map((file) =>
      asset(aulaVoiceUrl(file, AULA_VOICE_RELEASE), file),
    ),
    asset(voiceWeightsUrl(AULA_VOICE_WEIGHTS), AULA_VOICE_WEIGHTS),
    // The pt-BR release (#1429): its raw files, its ONNX export and its weight file.
    ...[AULA_VOICE_FILES_PT.model, AULA_VOICE_FILES_PT.config, AULA_VOICE_ONNX_PT].map((file) =>
      asset(aulaVoiceUrl(file, AULA_VOICE_RELEASE_PT), file),
    ),
    asset(voiceWeightsUrl(AULA_VOICE_WEIGHTS_PT), AULA_VOICE_WEIGHTS_PT),
    // The es-419 release (#1418): its raw files, its ONNX export and its weight file.
    ...[AULA_VOICE_FILES_ES.model, AULA_VOICE_FILES_ES.config, AULA_VOICE_ONNX_ES].map((file) =>
      asset(aulaVoiceUrl(file, AULA_VOICE_RELEASE_ES), file),
    ),
    asset(voiceWeightsUrl(AULA_VOICE_WEIGHTS_ES), AULA_VOICE_WEIGHTS_ES),
    // The Phonon voices of the tests (#934): the model and the voice file of each.
    ...[
      ...VOICES[PHONON_TEST_VOICE].files,
      ...VOICES[PHONON_SECOND_VOICE].files.slice(3),
      ...VOICES[PHONON_LONG_NAME_VOICE].files.slice(3),
    ].map((file) => ({
      url: file.url,
      file: path.join(cache, file.path),
      bytes: file.bytes,
      sha256: file.sha256,
    })),
    ...MUSIC_LIBRARY.instruments
      .flatMap((instrument) => instrument.takes)
      .map((file) => asset(assetUrl(MUSIC_HOST, file), file)),
  ];
}

/** The number of tries of one download. */
export const TRIES = 4;
/** The wait before the second try, in milliseconds. Each later wait is two times longer. */
export const FIRST_WAIT = 2000;

/** One HTTP GET: the bytes of the body, or why there are none (a network error, or an HTTP
 * status that is not 2xx). */
export type GetCapability = Capability<"get", (url: string) => Promise<Either<string, Uint8Array>>>;
/** A wait, in milliseconds. */
export type SleepCapability = Capability<"sleep", (ms: number) => Promise<void>>;
/** One line of progress. */
export type LogCapability = Capability<"log", (line: string) => void>;
type FsLike = Pick<typeof fsPromises, "readFile" | "writeFile" | "rename" | "mkdir"> & {
  existsSync: typeof existsSync;
};
export type FsCapability = Capability<"fs", FsLike>;

type AssetCapabilities = Capabilities<GetCapability | SleepCapability | LogCapability | FsCapability>;

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** Why `bytes` is not `asset`, or null when it is. */
function problemOf(asset: Asset, bytes: Uint8Array): string | null | undefined {
  if (bytes.byteLength !== asset.bytes) {
    return `${String(bytes.byteLength)} bytes, not ${String(asset.bytes)}`;
  }
  const hash = sha256(bytes);
  return hash === asset.sha256 ? null : `SHA-256 ${hash}, not ${asset.sha256}`;
}

/** Puts `asset` in its file, if it is not there with its SHA-256. True when it downloaded. */
async function fetchAsset(capabilities: AssetCapabilities, asset: Asset): Promise<boolean> {
  const name = path.basename(asset.file);
  if (capabilities.fs.existsSync(asset.file)) {
    const kept = new Uint8Array(await capabilities.fs.readFile(asset.file));
    if (problemOf(asset, kept) == null) return false;
  }
  const problems: string[] = [];
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    if (attempt > 1) await capabilities.sleep(FIRST_WAIT * 2 ** (attempt - 2));
    capabilities.log(`Downloading ${name} (${asset.url}), try ${String(attempt)} of ${String(TRIES)}`);
    const got = await capabilities.get(asset.url);
    const problem = got._tag === "Left" ? got.left : problemOf(asset, got.right);
    if (got._tag === "Right" && problem == null) {
      // A stop during the write leaves only the `.part` file: the kept file is whole or absent.
      await capabilities.fs.mkdir(path.dirname(asset.file), { recursive: true });
      await capabilities.fs.writeFile(`${asset.file}.part`, got.right);
      await capabilities.fs.rename(`${asset.file}.part`, asset.file);
      return true;
    }
    const why = problem ?? "no body";
    problems.push(`try ${String(attempt)}: ${why}`);
    capabilities.log(`${name}: ${why}`);
  }
  throw new Error(`Cannot download ${name} from ${asset.url} after ${String(TRIES)} tries (${problems.join("; ")})`);
}

/** Puts each of `assets` in its file, one after the other: the number of files it downloaded.
 * It throws an error that names the first file it cannot download. */
export async function fetchAssets(capabilities: AssetCapabilities, assets: readonly Asset[]): Promise<number> {
  let downloaded = 0;
  for (const asset of assets) {
    if (await fetchAsset(capabilities, asset)) downloaded++;
  }
  return downloaded;
}

/** The narrator's `fetch` in the tests: the tests read only the asset cache, so a file that is
 * not there with its SHA-256 is an error that names it and the command that downloads it. */
export const noDownload = (url: string): Promise<Response> =>
  Promise.reject(
    new Error(
      `${url.split("/").at(-1) ?? url} is not in ${ASSETS} with its pinned SHA-256. ` +
        "The tests do not download: run `node packages/dev-scripts/fetch-assets.ts` (`pnpm test` runs it first).",
    ),
  );
