---
"@beff/aula-cli": patch
---

A long narration text no longer stops the engine (#944). Before, the part-of-speech tagger trapped on a text of more than 4096 tokens, or on more than 512 texts in one call. Now it reads a long text in parts and splits a large batch. The tags are the same as before.
