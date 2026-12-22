// Contract 1 between aula-cloud and the aula of a video (ADR 36, docs/contracts/build-play.md): the number that each file and each first message carries, the first released
// aula of each contract, and the readers of its records. A reader accepts one number: its own
// `CONTRACT`. It reads `contract` first, then parses the record with its Beff type (parsers.ts). A
// refusal is one line: what is wrong, then the fix.
//
// `pnpm version-packages` updates contract-aula.json (packages/dev-scripts/contract-aula.ts). The
// Worker refuses an aula older than the first of its contract, and the cloud test builds with the
// first and the last.

import { printErrors } from "@beff/client";

import table from "./contract-aula.json" with { type: "json" };
import {
  type BuildBuilt,
  type BuildCueKey,
  type BuildFailed,
  type BuildMetadata,
  type HostData,
  type LiteStart,
  type PlayerMessage,
  Parsers,
} from "./parsers.ts";

/** The contract of this source: the one number that its readers accept, on both sides. */
export const CONTRACT = 1;

/** The first and the last released aula that write a contract. */
export type ContractAula = { readonly first: string; readonly last: string };

/** The first and the last released aula of each contract, by its number. A contract that no
 * released aula writes yet has no entry. */
export const CONTRACT_AULA: Readonly<Partial<Record<string, ContractAula>>> = { ...table };

/** The metadata file that `aula build --json-metadata` writes, in the repository folder. */
export const METADATA_FILE = "aula-build.json";

/** The file of the host data, at the site root. */
export const HOST_FILE = "aula-host.json";

/** The folder of the player in a site: the files of the npm package of the CLI. A path in it is of
 * the player; aula-cloud keeps one copy of each player and serves it to anyone. */
export const NPM_FOLDER = "aula-npm/";

/** The folder of the copies of aula's CDN files in a site, and the path of the CDN files on an
 * aula-cloud install: a file is at `aula-cdn/<key>`. */
export const CDN_FOLDER = "aula-cdn/";

/** The id of the player of `files` (each file of `aula-npm/`: its path in that folder and its
 * SHA-256): the SHA-256 of the lines `<sha256>  <path>`, sorted by path (the output of
 * `sha256sum`). */
export async function npmId(files: readonly { readonly path: string; readonly sha256: string }[]): Promise<string> {
  const lines = files
    .toSorted((a, b) => (a.path < b.path ? -1 : 1))
    .map(({ path, sha256 }) => `${sha256}  ${path}\n`)
    .join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lines));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The line of a contract mismatch: an aula that writes another contract than this install reads
 * (`aula`), or a host that follows another contract than this player (`host`). */
export function contractMismatch(
  mismatch: { readonly aula: string; readonly contract: number } | { readonly host: number },
): string {
  if ("host" in mismatch) {
    return `aula-cloud follows contract ${String(mismatch.host)}: the player of this video follows contract ${String(CONTRACT)}: build the video again`;
  }
  return `aula ${mismatch.aula} writes contract ${String(mismatch.contract)}: this install reads contract ${String(CONTRACT)}: update aula-cloud`;
}

/** A record of contract 1, or the one line of its refusal. */
export type Read<T> = { readonly value: T } | { readonly refused: string };

/** The parser of one Beff type. */
interface Parser<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false; errors: Parameters<typeof printErrors>[0] };
}

/** The `contract` of `value` when it is a number, else null. */
const contractOf = (value: unknown): number | null | undefined => {
  const contract: unknown = Reflect.get(Object(value), "contract");
  return typeof contract === "number" ? contract : null;
};

/** `value` parsed by `parser`, or the line `notOfType` of the first error of the parser. */
function parsed<T>(value: unknown, parser: Parser<T>, notOfType: (error: string) => string): Read<T> {
  const result = parser.safeParse(value);
  if (!result.success) return { refused: notOfType(printErrors(result.errors.slice(0, 1))) };
  return { value: result.data };
}

/** The line of a metadata file that is missing, is not JSON or is not of its type. */
export const noMetadata = (why: string): string =>
  `aula build wrote no metadata file of contract ${String(CONTRACT)} (${METADATA_FILE}): ${why}`;

/** The metadata file `value` of the aula `version` (the version that the Worker read before the
 * build, for a file with no `aula`): its contract, then its type and the rules that Beff cannot
 * say (a `built` file has a video, and each page is `""` or ends with `/`; each `thumbnail` is present; a `failed` file has an error). Beff treats
 * a field whose type includes `null` as optional, so a missing key is not a parser error. */
export function readMetadata(value: unknown, version: string): Read<BuildMetadata> {
  const contract = contractOf(value);
  if (contract != null && contract !== CONTRACT) {
    const aula: unknown = Reflect.get(Object(value), "aula");
    return { refused: contractMismatch({ aula: typeof aula === "string" ? aula : version, contract }) };
  }
  const result: unknown = Reflect.get(Object(value), "result");
  if (result === "failed") {
    const read = parsed<BuildFailed>(value, Parsers.BuildFailed, noMetadata);
    if ("value" in read && read.value.errors.length === 0)
      return { refused: noMetadata("a failed check has no error") };
    return read;
  }
  if (result !== "built") return { refused: noMetadata('its result is not "built" or "failed"') };
  const read = parsed<BuildBuilt>(value, Parsers.BuildBuilt, noMetadata);
  if (!("value" in read)) return read;
  if (read.value.videos.length === 0) return { refused: noMetadata("the site has no video") };
  const page = read.value.videos.find((video) => video.page !== "" && !video.page.endsWith("/"));
  if (page != null) return { refused: noMetadata(`the page ${page.page} of ${page.id} does not end with /`) };
  const raw = Object(value);
  const videos: unknown = Reflect.get(raw, "videos");
  if (Array.isArray(videos)) {
    for (const video of videos) {
      if (video == null || typeof video !== "object" || !("thumbnail" in video)) {
        const id: unknown = video != null && typeof video === "object" ? Reflect.get(video, "id") : undefined;
        return {
          refused: noMetadata(`the thumbnail of ${typeof id === "string" ? id : "a video"} is absent`),
        };
      }
    }
  }
  return read;
}

/** The host data `value` (`aula-host.json`), as a player of this contract reads it. */
export function readHostData(value: unknown): Read<HostData> {
  const contract = contractOf(value);
  if (contract != null && contract !== CONTRACT) return { refused: contractMismatch({ host: contract }) };
  return parsed<HostData>(
    value,
    Parsers.HostData,
    (error) => `the host data (${HOST_FILE}) is not of contract ${String(CONTRACT)}: ${error}`,
  );
}

/** The lite start data `value` (the `aula-lite` element of the card), as a lite player of this
 * contract reads it. */
export function readLiteStart(value: unknown): Read<LiteStart> {
  const contract = contractOf(value);
  if (contract != null && contract !== CONTRACT) return { refused: contractMismatch({ host: contract }) };
  return parsed<LiteStart>(
    value,
    Parsers.LiteStart,
    (error) => `the lite start data (aula-lite) is not of contract ${String(CONTRACT)}: ${error}`,
  );
}

/** The message `value` of a frame, when it is one of a player of this contract, else null: the frame
 * runs the code of a video, which can send any message. */
export function readPlayerMessage(value: unknown): PlayerMessage | null | undefined {
  if (contractOf(value) !== CONTRACT) return null;
  const message = Parsers.PlayerMessage.safeParse(value);
  if (!message.success) return null;
  const { seconds } = message.data;
  return seconds == null || (Number.isFinite(seconds) && seconds >= 0) ? message.data : null;
}

/** Canonical JSON in lexicographic property order, with the same hash as the engine. */
export async function cueHash(
  voice: string,
  { build, language, plain, sentencePause, sentences, words }: BuildCueKey,
): Promise<string> {
  const json = JSON.stringify({ key: { build, language, plain, sentencePause, sentences, words }, voice });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(json));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The text of each sentence of a cue, as `aula narrate` asks the host for it: its words of `plain` that
 * are not empty, with one space. */
export const sentenceTexts = ({ plain, sentences }: BuildCueKey): string[] =>
  sentences.map((first, at) =>
    plain
      .slice(first, sentences[at + 1])
      .filter((word) => word !== "")
      .join(" "),
  );
