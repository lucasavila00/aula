---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The narration no longer cuts quiet sound at the start and at the end of a sentence. Before, aula cut each sentence at its first and last loud sound, so soft starts (such as "h", "f" and "s") and the fade of the last sound were lost. Now each sentence keeps 150 ms of the voice's audio before its first sound and 200 ms after its last sound. The fade-in and the fade-out are in these margins, so no sound of the speech changes. The pauses between sentences and between paragraphs stay the same: a pause is still the time from the last sound to the next first sound. Each cue now starts 150 ms before its first word.

When the narration waits for a move, or plays an embed clip, before the first word of a sentence, the silence now comes before the quiet start of that sentence. Before, it could come between the quiet start and the word.
