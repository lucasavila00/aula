// A project of chapters that fail, one way each (runner.test.ts).
import { AulaVideo, say } from "@beff/aula";
import sayFirst from "./say-first.ts";
import notFinite from "./not-finite.ts";
import updaterThrows from "./updater-throws.ts";
import kitError from "./kit-error.ts";
import emptyParagraph from "./empty-paragraph.ts";
import badLatex from "./bad-latex.ts";
import itemInMove from "./item-in-move.ts";
import showFirst from "./show-first.ts";
import badHeading from "./bad-heading.ts";
import { theme } from "./theme.ts";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "errors",
  music: false,
  title: say`Errors`,
  theme,
  chapters: [sayFirst, notFinite, updaterThrows, kitError, emptyParagraph, badLatex, itemInMove, showFirst, badHeading],
});
