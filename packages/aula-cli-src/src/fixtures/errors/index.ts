// A project of chapters that fail, one way each (runner.test.ts).
import { defineProject } from "@beff/aula";
import sayFirst from "./say-first.ts";
import notFinite from "./not-finite.ts";
import updaterThrows from "./updater-throws.ts";
import kitError from "./kit-error.ts";
import emptyParagraph from "./empty-paragraph.ts";
import badLatex from "./bad-latex.ts";
import rowInMove from "./row-in-move.ts";
import showFirst from "./show-first.ts";
import badHeading from "./bad-heading.ts";
import { theme } from "./theme.ts";

export default defineProject({
  id: "errors",
  music: false,
  title: "Errors",
  theme,
  chapters: [sayFirst, notFinite, updaterThrows, kitError, emptyParagraph, badLatex, rowInMove, showFirst, badHeading],
});
