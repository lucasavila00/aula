---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The types of `@beff/aula` have only what an author calls.

**Before:** they also had the functions with which the `aula` program loads, checks and draws a video. A video could import them, but only the program can use them.

**Now:** these 22 values are gone: `isAulaChapter`, `noticeText`, `resolveChapters`, `resolveVideo`, `invalidDrawing`, `isAulaDrawing`, `checkChapter`, `checkFonts`, `checkLexicon`, `readChapter`, `renderChapter`, `renderScene`, `traceScene`, `exampleCards`, `renderDrawing`, `withProjectFonts`, `videoRun`, `projectFindings`, `playlistFindings`, `rulesOf`, `themePartProblems` and `badPart`.

All the types stay. These values stay too: `m`, `AulaChapter`, `AulaDrawing`, `embed`, `paragraph`, `pronounce`, `say`, `show`, `tagText`, `endsSentence`, `matchesGlob`, `TRACKS` and `NOTICE_BAND_SHARE`.
