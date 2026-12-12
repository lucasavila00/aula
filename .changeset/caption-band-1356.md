---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Caption band (#1356): the bottom quarter of the frame (y below −2), where captions show. `aula check` warns `caption-overlap` when a text of the content is in the band after a move (a text in the notice band gets only `notice-overlap`, and a text out of the safe area only `layout-frame`; a shape in the band is no finding). `aula preview` draws the top of the band as a thin amber dashed line. Captions are always at the bottom: `theme.captions.position` is removed, and the web player loses the Caption position setting (`aula.captions.position`); a stored value is ignored. The method gains Pictures 12.
