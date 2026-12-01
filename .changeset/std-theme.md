---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The theme moves out of the Rust engine into the standard library.

- `std.theme` is the default theme, and `defineProject({ theme })` is optional now. A project with no theme has `std.theme`. `m.Theme` and the `Theme` of `@beff/aula/text` are the same type as before, now defined by the standard library.
- The engine takes only the colour of the frame. The WIT record `theme` is removed: `chapter.render` takes `background: color`, and `chapter.text-pass` takes no theme.
- The example kit spreads `std.theme` and gives its colours.
