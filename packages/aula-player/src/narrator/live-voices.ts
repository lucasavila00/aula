// The part of the page that only a dynamic page has: the engine, the live voice and the hosted files (the weight
// file of the voice, the G2P models and the stems of the music). Only `liveVoices` (live.ts) loads this
// module (`files.voices` of the bag): a prebuilt page has no copy of it.
//
// Each sentence is a task on the worker pool (src/pool/page-pool.ts).

import type { Capabilities } from "@beff/diy";
import {
  type Either,
  fault,
  getEngineModulesMemoized,
  type NarrationCatalog,
  type PinnedFile,
  type RunStorageCapability,
} from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { CORE } from "aula-engine/core-files";
import type { PageWeights } from "aula-engine/site";
import { FileError } from "aula-ui/crash";

import { keepAsset } from "../asset-cache.ts";
import type { DocumentCapability, FilesCapability, PageAssetsCapability, ThreadCapability } from "../capabilities.ts";
import { pageData } from "../page-data.ts";
import { getPoolMemoized } from "../pool/page-pool.ts";
import { browserTask } from "../pool/tasks.ts";
import { type SharedFile, wasmName } from "../pool/voice-files.ts";
import { type Card, getCardMemoized } from "../splash/card.ts";
import { hostedFile, namedByUrl, readWithProgress } from "./download.ts";
import type { PageVoice } from "./serve.ts";

const SPEAK = browserTask("speech", "speak");

/** What the read of a hosted file uses. */
type HostedCapabilities = Capabilities<DocumentCapability | FilesCapability | HttpCapability | PageAssetsCapability>;

/** What a sentence on the pool uses. */
type VoiceCapabilities = Capabilities<
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** The engine's catalog, from the site list: the files of the text models and of the music. */
async function pageCatalog(capabilities: Capabilities<FilesCapability>): Promise<NarrationCatalog> {
  const now = capabilities.files.files();
  if (now == null) throw new Error("the page has no site files: no catalog of the hosted files");
  return now.catalog();
}

/** A hosted file at its URL in the site list, from Cache Storage or a checked download. */
async function hostedCopy(
  capabilities: Capabilities<FilesCapability | HttpCapability | PageAssetsCapability>,
  file: PinnedFile,
): Promise<Either<string, ArrayBuffer>> {
  const now = capabilities.files.files();
  if (now == null) throw new Error(`the page has no site files: no URL of the hosted file ${file.name}`);
  return hostedFile(capabilities, file, await now.hostedUrl(file));
}

/** Compiles the engine: the first worker that asks for it waits less. The page never runs it. */
export const startEngine = (
  capabilities: Capabilities<DocumentCapability | PageAssetsCapability | RunStorageCapability>,
): void => {
  // The loading card says that the script of the page runs.
  getCardMemoized(capabilities);
  void getEngineModulesMemoized(capabilities);
};

/** The compiled core module of the engine with the shared name `name` (`wasmName`). */
export async function engineModule(
  capabilities: Capabilities<PageAssetsCapability | RunStorageCapability>,
  name: string,
): Promise<unknown> {
  const url =
    Object.entries(CORE).find(([file]) => wasmName(file) === name)?.[1] ?? fault(`the pool shares no value ${name}`);
  return (await getEngineModulesMemoized(capabilities))[url.href];
}

/** The hosted file with the SHA-256 `sha256` for the workers: the weight file of the live voice, which the page
 * preloads (`assets.hosted`), or a file whose pin is in the catalog: a file of the text models or a stem of the
 * music library. A stem that does not download is shared as its message, and the build shows it as an error of
 * the music. */
export async function sharedHostedFile(capabilities: HostedCapabilities, sha256: string): Promise<SharedFile> {
  const { live } = pageData(capabilities.document);
  if (live?.sha256 === sha256) {
    const got = await capabilities.assets.hosted(live);
    if (got._tag === "Left") throw new Error(got.left);
    return got.right.buffer;
  }
  const catalog = await pageCatalog(capabilities);
  const textModel = catalog.textModels.flatMap((row) => row.files).find((one) => one.sha256 === sha256);
  if (textModel != null) {
    const got = await hostedCopy(capabilities, textModel);
    if (got._tag === "Left") throw new Error(got.left);
    return got.right;
  }
  const stem = catalog.tracks
    .flatMap((track) => track.instruments.flatMap((instrument) => instrument.takes))
    .find((one) => one.sha256 === sha256);
  if (stem == null) throw new Error(`the page has no hosted file ${sha256}`);
  const got = await hostedCopy(capabilities, stem);
  return got._tag === "Right" ? got.right : { failed: got.left };
}

/** The speech of a sentence (`PageVoice.speak`), from a task on the pool. */
export const speak = (
  capabilities: VoiceCapabilities,
  ...[sentence, language]: Parameters<PageVoice["speak"]>
): ReturnType<PageVoice["speak"]> => getPoolMemoized(capabilities).run(SPEAK, { sentence, language }, {});

/** Gives the loading card of the page to `tell` (`tellCard` of live.ts calls it). */
export function tellCard(
  capabilities: Capabilities<DocumentCapability | RunStorageCapability>,
  tell: (card: Card) => void,
): void {
  tell(getCardMemoized(capabilities));
}

/** The weight file `file` of the live voice (its URL, its length and
 * its SHA-256). On a page that plays a video, its request (`request`: the inline script in the
 * page's head, `voiceScript` of `early.ts`) starts at the first byte of the HTML, in parallel
 * with the engine; on another page, at the first call. This checks the SHA-256 of the bytes and
 * keeps them in the page's Cache Storage (src/asset-cache.ts). The loading card shows the download, on the clock
 * `now` in milliseconds. One
 * try, with no retry: a failure is the error screen, with the URL of the file. */
export async function readWeights(
  capabilities: Capabilities<DocumentCapability | PageAssetsCapability | RunStorageCapability>,
  file: PageWeights,
  request: (() => Promise<Response>) | null | undefined,
  now: () => number,
): Promise<Uint8Array<ArrayBuffer>> {
  const start = request ?? fault("the page has no request for the weight file of the live voice", "report it");
  const { url } = file;
  const card = getCardMemoized(capabilities);
  card.voice("download", 0, null);
  const response = await namedByUrl(url, start());
  if (!response.ok) throw new FileError(url, new Error(`HTTP ${String(response.status)}`));
  const bytes = await namedByUrl(
    url,
    readWithProgress(
      response,
      file.bytes,
      (received, total) => {
        card.voice("download", received, total);
      },
      now,
      100,
    ),
  );
  const checked = await keepAsset(capabilities.assets.cache, url, bytes, file.sha256);
  if (checked._tag === "Left") throw new Error(checked.left);
  card.voice("downloaded", bytes.length, bytes.length);
  return bytes;
}
