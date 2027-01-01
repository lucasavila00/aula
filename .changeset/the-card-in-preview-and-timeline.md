---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula preview` draws the card of each chapter, and `aula timeline` lists it:

- `aula preview` writes `stills/card.png` for each chapter, and the sheet of the stills has it. Before, only the title card of the video had a still.
- `aula timeline` prints the card as the first row of a chapter: `4    0.0s Double the side (card)`.
- The still of a card with a short heading shows the card after it came in, not in the middle of its fade.
