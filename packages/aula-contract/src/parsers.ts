// The validators of the records that crates/aula-contract declares (Beff, generated from their types into
// generated/parsers by scripts/build.ts).

import type { PageMessage, PlayerMessage, SoundList, Start, VideoTimes } from "./generated/contract.ts";
import parse from "./generated/parsers/parser.js";

export const Parsers = parse.buildParsers<{
  Start: Start;
  PlayerMessage: PlayerMessage;
  PageMessage: PageMessage;
  VideoTimes: VideoTimes;
  SoundList: SoundList;
}>();
