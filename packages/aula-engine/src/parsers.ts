// The validators of the data that crates/aula-contract, crates/aula-site and crates/aula-sounds-page declare (Beff, generated
// from their types into generated/parsers by scripts/engine-build.ts).

import type { PageMessage, PlayerMessage, Start, VideoTimes } from "./generated/contract.ts";
import type { PageData, SiteList } from "./generated/site.ts";
import type { SoundList } from "./generated/sounds-page.ts";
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
