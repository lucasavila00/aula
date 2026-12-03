---
"@beff/aula-cli": patch
"@beff/aula": patch
---

The narrator gives the place of each word in Unicode characters (code points), as the engine counts them. Before, it gave UTF-16 units. After a character outside the Basic Multilingual Plane (an emoji, `𝑥`), each later word had a place that was too large, and a move could start on the wrong word.
