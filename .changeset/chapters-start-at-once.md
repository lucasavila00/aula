---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

A chapter starts at once: there is no silence before the title or before a heading (it was 0.8 s and 1.4 s). So a click on a chapter plays its heading at once. The pause between two chapters is now at the end of the chapter, and it is 1.0 s (it was 1.65 s). The pause after the title is 1.2 s (it was 1.7 s), and the pause after a heading is 1.0 s (it was 1.1 s): the chapter card is docked 1.0 s after the heading ends. The narration script cue has no `leadIn` field now.
