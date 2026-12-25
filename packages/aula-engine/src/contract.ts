// The contract between aula and a host of its videos (docs/contracts/build-play.md): its records and its paths,
// from crates/aula-contract, and the readers of the records of a player and its host. A reader parses the record
// with its Beff type (parsers.ts), and ignores a field that it does not know. A refusal is one line.

import { printErrors } from "@beff/client";

import {
  type FullStart,
  HOST_FILE,
  type HostData,
  type LiteStart,
  type PageMessage,
  type PlayerMessage,
  type VideoScript,
  type VideoTimes,
} from "./generated/contract.ts";
import { parseJson } from "./errors.ts";
import { Parsers } from "./parsers.ts";

export * from "./generated/contract.ts";

/** A record of the contract, or the one line of its refusal. */
export type Read<T> = { readonly value: T } | { readonly refused: string };

/** The parser of one Beff type. */
interface Parser<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false; errors: Parameters<typeof printErrors>[0] };
}

/** `value` parsed by `parser`, or the line `notOfType` of the first error of the parser. */
function parsed<T>(value: unknown, parser: Parser<T>, notOfType: (error: string) => string): Read<T> {
  const result = parser.safeParse(value);
  if (!result.success) return { refused: notOfType(printErrors(result.errors.slice(0, 1))) };
  return { value: result.data };
}

/** The host data `value` (`aula-host.json`), as a player reads it. */
export function readHostData(value: unknown): Read<HostData> {
  return parsed<HostData>(
    value,
    Parsers.HostData,
    (error) => `the host data (${HOST_FILE}) is not of the contract: ${error}`,
  );
}

/** The JSON text `text` parsed by `parser`; a text that is not JSON is refused as another value is. */
function parsedText<T>(text: string, parser: Parser<T>, notOfType: (error: string) => string): Read<T> {
  const json = parseJson(text);
  return json._tag === "Left" ? { refused: notOfType(json.left.message) } : parsed(json.right, parser, notOfType);
}

/** The narration script of a video, from the text of its file in the bundle of the video. */
export function readVideoScript(text: string): Read<VideoScript> {
  return parsedText<VideoScript>(
    text,
    Parsers.VideoScript,
    (error) => `the script of the video is not of the contract: ${error}`,
  );
}

/** The times of a video by a voice, from the text of their file. */
export function readVideoTimes(text: string): Read<VideoTimes> {
  return parsedText<VideoTimes>(
    text,
    Parsers.VideoTimes,
    (error) => `the times of the video are not of the contract: ${error}`,
  );
}

/** The start data `value` of a full player (the `aula-full` element of its page), as it reads it. */
export function readFullStart(value: unknown): Read<FullStart> {
  return parsed<FullStart>(
    value,
    Parsers.FullStart,
    (error) => `the start data of the full player (aula-full) is not of the contract: ${error}`,
  );
}

/** The lite start data `value` (the `aula-lite` element of the card), as a lite player reads it. */
export function readLiteStart(value: unknown): Read<LiteStart> {
  return parsed<LiteStart>(
    value,
    Parsers.LiteStart,
    (error) => `the lite start data (aula-lite) is not of the contract: ${error}`,
  );
}

/** The message `value` of a frame, when it is one of a player, else null: the frame
 * runs the code of a video, which can send any message. */
export function readPlayerMessage(value: unknown): PlayerMessage | null | undefined {
  const message = Parsers.PlayerMessage.safeParse(value);
  return message.success ? message.data : null;
}

/** The message `value` of the page that shows a player in a frame, when it is one that this player knows, else null. */
export function readPageMessage(value: unknown): PageMessage | null | undefined {
  const message = Parsers.PageMessage.safeParse(value);
  return message.success ? message.data : null;
}
