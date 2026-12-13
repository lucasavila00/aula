---
"@beff/aula": minor
---

No default parameters outside the Manim CE API (#1469): the lint rule `aula/no-default-parameters` is an error, and every parameter outside the `m` surface now requires its argument explicitly. The exported functions that had a default now require that argument: `paragraph(notes, options)`, `bundleWorkspace(bundler, tree, root, entry)`, the `options` of `checkChapter`, `readChapter`, `renderScene`, `checkFonts`, `checkLexicon` and `checkTitle`, the `lexicon` of `phonemize`, `phonemizePtBr`, `phonemizeEs`, `phonemizeMany` and `phonemizeWithUnknowns`, the `host` of `definedAt`, and the language strings of the web app (`showCrash`/`showStale` `strings`, `siteRouter` `history`, the splash `rows`/`status` strings). Pass the former default explicitly (`{}`, `uiStrings("en")`, `"index.ts"`, …). The `m` API itself keeps Manim CE's defaults exactly.
