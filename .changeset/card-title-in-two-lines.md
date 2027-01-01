---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

A chapter title that is too wide for one line is now cut into two lines, with the rule that cuts the captions.

**Before:** the card had each title on one line. "Una petición se convierte en un video" went from one side of the frame to the other, and a longer title got smaller.

**Now:** a title that is wider than two thirds of the frame is in two lines, at the full size: "Una petición / se convierte en un video". The card of the intro does the same. A title that is too long for two lines gets smaller. A card of your own does not change.

`m.chapterCard` takes the language as its last argument: `m.chapterCard(title, kicker, heading.theme, heading.language)`.
