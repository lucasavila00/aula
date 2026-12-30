---
"@beff/aula-cli": minor
---

`aula export` keeps the text between `<` and `>` in the subtitles of the MP4 file.

**Before:** The subtitle track lost such a text: "A Vec<T> holds it." showed as "A Vec holds it.", and "So a < b and c > d." as "So a  d.". The captions of the player were right.

**Now:** The subtitles have all the words of the narration.
