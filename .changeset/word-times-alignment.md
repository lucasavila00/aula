---
"@beff/aula-cli": patch
---

Kokoro's word times are on the right words. Before, a short word near another word could get the time of the next word: in "From the text, …", "the" got the time of "text". Now each word is phonemized alone, and its sounds are aligned to the spoken sounds with the fewest edits (`alignWords` of `@beff/aula-narration`). A word ends at its last sound, not after the mark that follows it.
