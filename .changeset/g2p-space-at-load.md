---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The G2P, which turns the text of the narration into phonemes, reserves its memory one time, when its model loads. Before, it reserved memory again for each longer sentence. A text of more than about 250 words with no sentence end is now an error: before, the limit was about 1,000 words.
