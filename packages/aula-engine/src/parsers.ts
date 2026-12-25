// The validators of the data that crates/aula-contract and crates/aula-site declare (Beff, generated
// from their types into generated/parsers by scripts/engine-build.ts).

import type {
  FullStart,
  HostData,
  LiteStart,
  MissingSpeech,
  PageMessage,
  PlayerMessage,
  Snapshot,
  VideoScript,
  VideoTimes,
} from "./generated/contract.ts";
import type { BundleManifest, PageData, SiteList } from "./generated/site.ts";
import parse from "./generated/parsers/parser.js";

export const Parsers = parse.buildParsers<{
  MissingSpeech: ReadonlyArray<MissingSpeech>;
  HostData: HostData;
  FullStart: FullStart;
  LiteStart: LiteStart;
  PlayerMessage: PlayerMessage;
  PageMessage: PageMessage;
  Snapshot: Snapshot;
  VideoScript: VideoScript;
  VideoTimes: VideoTimes;
  PageData: PageData;
  BundleManifest: BundleManifest;
  SiteList: SiteList;
}>();
