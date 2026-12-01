---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The chapter card moves out of the Rust engine into a TypeScript standard library. `@beff/aula` exports it as the namespace `std`.

- `std.card` draws the title card, the chapter cards and the docked heading, with the public API. It is the default card of every project. A project can give its own card: `defineProject({ card })`. A card is a function `(s, heading) => void`. The types are `Card` and `Heading`.
- `std.chapterCard` and `std.dockedHeading` are the two pictures of the default card.
- The engine has two small hooks for the card: `headingCue` (the times of the heading cue) and `chrome` (the objects that `fadeAll`, `clear` and `canvas` leave). The `titleCard` call of the engine component is removed.
- While the heading docks, the chapter number (`03 / 04`) stays 0.3 units after the moving heading on each frame. Before, it faded in at its docked place, and it touched or crossed the end of a long heading (#333).
