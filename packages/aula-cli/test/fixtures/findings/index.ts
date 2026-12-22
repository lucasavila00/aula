// A repository in which each video but `clean` has its own kind of finding (test/program/check.test.ts).
import { AulaSeries } from "@beff/aula";

import errors from "./errors/index.ts";
import moveErrors from "./move-errors/index.ts";
import unloaded from "./unloaded/index.ts";
import notes from "./notes/index.ts";
import camera from "./camera/index.ts";
import longParagraph from "./long-paragraph/index.ts";
import heldPicture from "./held-picture/index.ts";
import voiceLanguage from "./voice-language/index.ts";
import badFont from "./bad-font/index.ts";
import badTitle from "./bad-title/index.ts";
import badLexicon from "./bad-lexicon/index.ts";
import clean from "./clean/index.ts";
import open from "./open/index.ts";
import wip from "./wip/index.ts";

export default AulaSeries({
  id: "findings",
  title: "Findings",
  videos: [
    errors,
    moveErrors,
    unloaded,
    notes,
    camera,
    longParagraph,
    heldPicture,
    voiceLanguage,
    badFont,
    badTitle,
    badLexicon,
    clean,
    open,
    wip,
  ],
});
