---
"@beff/aula": patch
---

`m.ApplyComplexFunction` moves the points in straight lines, as Manim CE 0.22.1 does. Before, it moved them on an arc of the angle of `function([1, 0])`. Manim's `_init_path_func` would set that arc, but nothing calls it, so Manim's path arc stays 0.
