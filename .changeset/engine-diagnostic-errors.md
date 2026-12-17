---
"@beff/aula": patch
---

Every engine call that fails with a diagnostic throws an `AulaError` with the text of the problem, also outside a run (`LabeledPolygram`, `Graph` layouts, `plotImplicitCurve`): not `Error: [object Object] (see error.payload)`.
