// The validators of the data that crates/aula-site and crates/aula-sounds-page declare (Beff, generated
// from their types into generated/parsers by scripts/engine-build.ts).

import type { PageData, SiteList } from "./generated/site.ts";
import type { SoundList } from "./generated/sounds-page.ts";
import parse from "./generated/parsers/parser.js";

export const Parsers = parse.buildParsers<{
  PageData: PageData;
  SiteList: SiteList;
  SoundList: SoundList;
}>();
