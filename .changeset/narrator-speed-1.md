---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The narrator speaks the title and the headings at the normal speed, as it speaks the paragraphs (#527). Before, they were at speed 0.9, and a short cue, such as a heading, had a quiet extra vowel at its end ("A bank in two columnsE"). The narration of the title and of each heading is now shorter, so the word times, the timeline and the length of each video change a little. No API has a speed now: in `@beff/aula/text`, a script cue (`ScriptCue`) has no `speed`, and in `@beff/aula/run`, the options of the `tts` model (`speak`, `durations` and `encode`) have no `speed`. The engine always gives the model speed 1.
