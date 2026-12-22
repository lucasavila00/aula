// Contract 1 between aula-cloud and the aula of a video (ADR 36, docs/contracts/build-play.md): the number that each file and each first message carries, the first released
// aula of each contract, and the readers of its records. A reader accepts one number: its own
// `CONTRACT`. It reads `contract` first, then parses the record with its Beff type (parsers.ts). A
// refusal is one line: what is wrong, then the fix.
//
// `pnpm version-packages` updates contract-aula.json (packages/dev-scripts/contract-aula.ts). The
// cloud test builds with the first and the last.

import { printErrors } from "@beff/client";

import table from "./contract-aula.json" with { type: "json" };
import {
  type BuildCueKey,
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

/** The file of the host data, at the site root. */
export const HOST_FILE = "aula-host.json";

/** The folder of the player in a site: the files of the npm package of the CLI. A path in it is of
 * the player; aula-cloud keeps the player of each version of aula one time and serves it to anyone. */
export const NPM_FOLDER = "aula-npm/";

/** The line of a contract mismatch: a host that follows another contract than this player. */
const otherContract = (host: number): string =>
  `aula-cloud follows contract ${String(host)}: the player of this video follows contract ${String(CONTRACT)}: build the video again`;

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

/** The host data `value` (`aula-host.json`), as a player of this contract reads it. */
export function readHostData(value: unknown): Read<HostData> {
  const contract = contractOf(value);
  if (contract != null && contract !== CONTRACT) return { refused: otherContract(contract) };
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
  if (contract != null && contract !== CONTRACT) return { refused: otherContract(contract) };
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
