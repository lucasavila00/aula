// The validators of the data that crates/aula-contract declares (Beff, generated from its types into
// generated/parsers by scripts/engine-build.ts).

import type { HostData, LiteStart, MissingCue, PlayerMessage, Snapshot } from "./generated/contract.ts";
import parse from "./generated/parsers/parser.js";

export const Parsers = parse.buildParsers<{
  MissingCues: ReadonlyArray<MissingCue>;
  HostData: HostData;
  LiteStart: LiteStart;
  PlayerMessage: PlayerMessage;
  Snapshot: Snapshot;
}>();
