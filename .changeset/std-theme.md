---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The theme moves out of the Rust engine into TypeScript, in `m`.

- `m.theme` is the default theme, and `defineProject({ theme })` is optional now. A project with no theme has `m.theme`. `m.Theme` and the `Theme` of `@beff/aula/text` are the same type as before.
- The engine takes only the colour of the frame. The WIT record `theme` is removed: `chapter.render` takes `background: color`, and `chapter.text-pass` takes no theme.
- The namespace `std` of the first version of the card is removed: its parts are in `m` (`m.card`, `m.chapterCard`, `m.dockedHeading`, `m.NUMBER_GAP`, `m.theme`).
- The example kit spreads `m.theme` and gives its colours.
