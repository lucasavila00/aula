---
"@beff/aula": patch
---

The Lottie file follows a change of the drawing order of objects on screen, as `s.bringToBack(...)` makes. Before, a leaf kept the layer of its first frame, so the change did not show in `aula preview`, `aula web` or `aula render`.
