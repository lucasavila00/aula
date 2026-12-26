---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The title of a chapter no longer stays on the picture. The chapter card has a new look: "Chapter 2" is above the title, in the language of the project ("Capítulo 2"), and there is no line below it. The card fades out before the first word of the chapter. Before, the title moved to the top left, got the number "02 / 05" and stayed to the end of the chapter.

- `m.dockedHeading`, `m.NUMBER_GAP`, `heading.chrome` and the theme values `docked`, `dockedSize` and `numberSize` are gone. The colour and the size of the notice are `noticeColor` and `noticeSize`.
- `s.addFixedInFrameMobjects(logo)` puts an object in screen space: the ambient motion does not move it, and `s.fadeAll` leaves it. Use it in place of `heading.chrome`.
- `Heading` has the field `language`.
- `layout-frame` has no rule for the title: the safe area is the same on the four sides.
- A fact of the stage has `fixedInFrame` in place of `chrome`.
