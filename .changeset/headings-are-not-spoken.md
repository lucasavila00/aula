---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

**The narrator does not read the heading of a chapter.**

**Before:** the narrator read the heading of each chapter, and `heading` was a `` say`…` ``.

**Now:** the card of a chapter shows its heading in silence, and `heading` is a plain text: `heading: "Double the side"`. Write the headings of your chapters in this form: a `` say`…` `` there is a type error. The type `SayTimelineItem` and the error `heading-no-spoken` are gone.

- About 3.5 seconds pass from the last word of a chapter to the first word of the next one: 1 second at the end of a chapter, in place of 2 or more, then the card for 2.5 seconds. `paragraphPauseSeconds` of the last paragraph still sets the pause at the end of its chapter.
- The first sentence of a chapter must be clear without its heading (Scripts 9 of the method). Read the script with `aula timeline --words`.
- `aula timeline` has a row for the card of each chapter, and `aula preview` writes `stills/card.png`. The time of the card is not in the numbers of the pace.
- The music rises under the card of a chapter, and it is low again at the first word. Before, it stayed low from one chapter to the next.
- The title card ends 1 second after the title. Before, about 2 seconds passed.
