---
"@beff/aula": minor
---

Public API parameter defaults restored after #1499 (#1469): `paragraph(notes = {}, options = {})` takes no argument or only its notes again (`paragraph()`, `paragraph(notes)`), as it did before #1499, and the Manim method `alignOnBorder(direction, buff = MED_LARGE_BUFF)` takes its `MED_LARGE_BUFF` default again. Calls that pass the former defaults explicitly (`paragraph({}, {})`, `alignOnBorder(direction, buff)`) keep working unchanged. Defaults inside the engine stay strict: only this published surface (the `@beff/aula` entry and the `m` Manim API) regains defaults.
