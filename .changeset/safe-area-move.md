---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

`aula check` and `aula timeline` say where an object outside the safe area is, and how far to move it. The warnings of the heading, of the edges, of the notice band and of the caption band give the box of the object and the move that corrects it, in scene units:

```text
229:13 warning[layout-frame]: too near the heading "01 / 05": a Dot (x -1.59 to -1.37, y 3.07 to 3.29); move it 0.03 down
```

An object that is too large for a move to correct has "make it smaller" in place of the move.
