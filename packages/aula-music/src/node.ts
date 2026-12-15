// The music bed in Node, for the aula command: the stem files of a bed, from `MUSIC_HOST` through
// the asset cache of aula-voice (`hostedFile`).
import type { Capabilities } from "@beff/diy";

import { type AulaVoiceOptions, bytesOf, type FsCapability, hostedFile } from "aula-voice/node";
import { MUSIC_HOST, type StemFile, stemSamples } from "./music.ts";

/** The bytes of the stem files `files`, from `MUSIC_HOST` through the asset cache. */
export async function musicStemFiles(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  files: readonly StemFile[],
): Promise<Uint8Array[]> {
  const got = await Promise.all(files.map((file) => hostedFile(capabilities, options, MUSIC_HOST, file)));
  return got.map(bytesOf);
}

/** The samples of the stem files `files` (`musicStemFiles`), checked as stems of the library. */
export async function musicStems(
  capabilities: Capabilities<FsCapability>,
  options: AulaVoiceOptions,
  files: readonly StemFile[],
): Promise<Int16Array[]> {
  const bytes = await musicStemFiles(capabilities, options, files);
  return bytes.map((b, i) => stemSamples(b, files[i]?.path ?? ""));
}
