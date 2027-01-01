---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

aula keeps `"Why?" she asked.` and "43 min. a pé" in one sentence, and reads more short words, such as "Sta. María" and "o sr. Hill".

**Before:** aula ended a sentence at each `?`, `!` and `…` inside a quotation, and at the point of "min." or "núm.", also before a small letter: the voice stopped there, and a caption could break there. "Sta.", "Fco.", "Srta." in Portuguese, "Dept." and others were read as they are written, and their point ended the sentence.

**Now:** the sentence goes on before a small letter when the mark is inside a closing quotation mark or bracket, or when the point belongs to a label, a unit or a title. About 110 more short words are read in full in the three languages. A short word with two meanings, such as the English "Ft." ("Fort", "feet" or "featuring") or the Spanish "Col." ("coronel" or "colonia"), is a `say-unclear` error with a line for each one.
