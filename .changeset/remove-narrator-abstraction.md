---
"@beff/aula-cli": patch
"@beff/aula": patch
---

aula has one narrator, aula-voice, so the code for many narrators is removed. The status line of the web app is simpler: on first use it shows the download of the narrator ("downloading the narrator, 12 of 34 MB"), then the cue that it speaks. The numbered start steps and "(longer than usual)" are removed.

The engine draws a chapter only on its full narration: a cue for the heading and for each paragraph. `renderChapter` with fewer cues than the text, and `chapterNarration` with fewer speeches than cues, are errors now. Before, they drew the chapter up to the narrated end (a prefix). The web app does not use this since it adds each chapter only when all its cues are narrated.
