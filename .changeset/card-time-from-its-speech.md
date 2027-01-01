---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

**A chapter card that nobody speaks now stays as long as the voice would need to say its text.**

**Before:** each silent card had 1.4 seconds, for a heading of one word and for one of eight words.

**Now:** a silent card has 0.8 seconds, in which it comes in, plus the predicted length of the speech of its text. The first word still comes 1.1 seconds after that. aula predicts the length with its own voice, for each narrator, and makes no sound.

- `heading.end` of a card of a project has the new time.
- A video with silent cards gets longer.
