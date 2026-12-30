// The validators of the data that crates/aula-site declares (Beff, generated
// from its types into generated/parsers by scripts/engine-build.ts).

import type { PageData, SiteList, SoundList } from "./generated/site.ts";
import parse from "./generated/parsers/parser.js";

export const Parsers = parse.buildParsers<{
  PageData: PageData;
  SiteList: SiteList;
  SoundList: SoundList;
}>();
