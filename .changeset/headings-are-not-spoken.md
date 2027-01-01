---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**A theme says which cards the narrator speaks: `speakTitle` and `speakHeadings` of `theme.narration`. The method turns the headings off.**

**Before:** the narrator always read the title of the video and the heading of each chapter.

**Now:** `speakTitle` and `speakHeadings` decide it. `m.theme` has `true` for both. `method` has `speakHeadings: false`: the card of a chapter shows its heading in silence. To hear the headings again, give `narration: { speakHeadings: true }` in your theme.

- With the method, about 3.5 seconds pass from the last word of a chapter to the first word of the next one. The card is there for 2.5 of them.
- The first sentence of a chapter must be clear without its heading (Scripts 9 of the method). Read the script with `aula timeline --words`.
- `aula timeline` says `(card, not spoken)` for a silent card, and it has a row for the title card. `--words` has a line `--- 2. Words become times (card, not spoken) ---` before each chapter.
- The music rises under a silent card, and it is low again at the first word.
- In each video, the silence after the title and at the end of a chapter is 1 second. Before, it was 1.7 seconds after the title and 2 or more at the end of a chapter. `paragraphPauseSeconds` of the last paragraph still sets the pause at the end of its chapter.
