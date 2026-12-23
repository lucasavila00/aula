---
"@beff/aula": minor
"@beff/aula-method": minor
"@beff/aula-cli": minor
---

A video can no longer change the mode or the accent colour of the player: `mode` and `page.accent` are not in the theme, and the error `accent-contrast` is gone. The types `Mode`, `ColorPair` and `ColorPart` are gone too.

- The page is light or dark as the computer is, or as the person who watches chose.
- The tabs, the selected chapter, the times and the focus ring have the accent of aula, for each video.

A video still chooses all the colours of its own picture, with `theme.picture`.
