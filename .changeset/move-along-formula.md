---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`m.MoveAlongPath` runs in the engine, and the saved scene has its motion as a formula: the path, and the speed on it. Before, the scene had one position for each 1/60 second. The option `reverseRateFunction` of `m.MoveAlongPath` now works; before, it did nothing.
