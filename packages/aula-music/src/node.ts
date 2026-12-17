// The music bed in Node, for the aula command: the stem files of a bed, from `MUSIC_HOST` through
// the asset cache of aula-voice (`hostedFile`).
import type { Capabilities } from "@beff/diy";
import { getEngineMemoized, type RunStorageCapability, type AssetsCapability } from "aula-engine";

import { type AulaVoiceOptions, bytesOf, type FsCapability, hostedFile, placed } from "aula-voice/node";
import { type StemFile, stemSamples } from "./music.ts";

/** The bytes of the stem files `files`, from `MUSIC_HOST` through the asset cache. */
export async function musicStemFiles(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  options: AulaVoiceOptions,
  files: readonly StemFile[],
): Promise<Uint8Array[]> {
  const hosted = await placed(capabilities, files);
  const got = await Promise.all(hosted.map((file) => hostedFile(capabilities, options, file)));
  return got.map(bytesOf);
}

/** The samples of the stem files `files` (`musicStemFiles`), checked as stems of the library. */
export async function musicStems(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  options: AulaVoiceOptions,
  files: readonly StemFile[],
): Promise<Int16Array[]> {
  const bytes = await musicStemFiles(capabilities, options, files);
  const client = await getEngineMemoized(capabilities);
  return bytes.map((b, i) => stemSamples(client, b, files[i]?.name ?? ""));
}
