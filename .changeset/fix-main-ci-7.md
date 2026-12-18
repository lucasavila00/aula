---
"@beff/aula": patch
---

Fix the package declarations and static checks. The vector field range type no longer mirrors the
engine's WIT `field-range` name while `m` keeps `FieldRange`, the animation module drops an unused
import, and the engine declarations no longer carry issue numbers or a private package name in
their comments. No API or behavior changes.
