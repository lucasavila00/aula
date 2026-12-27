// The validators of the data that crates/aula-contract and crates/aula-site declare (Beff, generated
// from their types into generated/parsers by scripts/engine-build.ts).

import type {
  MissingSpeech,
  PageMessage,
  PlayerMessage,
  Snapshot,
  Start,
  VideoTimes,
} from "./generated/contract.ts";
import type { PageData, SiteList } from "./generated/site.ts";
import parse from "./generated/parsers/parser.js";

export const Parsers = parse.buildParsers<{
  MissingSpeech: ReadonlyArray<MissingSpeech>;
  Start: Start;
  PlayerMessage: PlayerMessage;
  PageMessage: PageMessage;
  Snapshot: Snapshot;
  VideoTimes: VideoTimes;
  PageData: PageData;
  SiteList: SiteList;
}>();
