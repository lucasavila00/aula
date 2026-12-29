// The validators of the data that crates/aula-contract and crates/aula-site declare (Beff, generated
// from their types into generated/parsers by scripts/engine-build.ts).

import type { PageMessage, PlayerMessage, Start, VideoTimes } from "./generated/contract.ts";
import type { PageData, SiteList, SoundList } from "./generated/site.ts";
import parse from "./generated/parsers/parser.js";

export const Parsers = parse.buildParsers<{
  Start: Start;
  PlayerMessage: PlayerMessage;
  PageMessage: PageMessage;
  VideoTimes: VideoTimes;
  PageData: PageData;
  SiteList: SiteList;
  SoundList: SoundList;
}>();
