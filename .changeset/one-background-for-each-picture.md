---
"@beff/aula": patch
"@beff/aula-cli": patch
---

A thumbnail and `aula draw` show an object with a negative z-index, as a chapter does: `setZIndex(-1)` puts it behind the other objects and over the background. `renderScene` and `traceScene` take the background as their second argument.
