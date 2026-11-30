// A project of chapters that fail, one way each (runner.test.ts).
import { defineProject } from "@beff/lonim";
import sayFirst from "./say-first.ts";
import notFinite from "./not-finite.ts";
import misspelled from "./misspelled.ts";
import updaterThrows from "./updater-throws.ts";
import kitError from "./kit-error.ts";
import emptyParagraph from "./empty-paragraph.ts";
import misspelledName from "./misspelled-name.ts";
import badLatex from "./bad-latex.ts";
import rowInMove from "./row-in-move.ts";
import showFirst from "./show-first.ts";

export default defineProject({
  title: "Errors",
  article: "",
  chapters: [
    sayFirst,
    notFinite,
    misspelled,
    updaterThrows,
    kitError,
    emptyParagraph,
    misspelledName,
    badLatex,
    rowInMove,
    showFirst,
  ],
});
