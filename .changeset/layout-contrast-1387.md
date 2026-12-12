---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula check` warns `layout-contrast` when a text has a contrast below 4.5:1 on its background (#1387): after each move, each visible text (the chrome included) is measured against the frame background and the filled regions drawn under it that cover it, mixed in draw order; a text over a picture is not checked. A fade or colour change that passes through low contrast mid-move is not flagged.
