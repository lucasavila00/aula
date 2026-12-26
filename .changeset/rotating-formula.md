---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`m.Rotating` runs in the engine, and the saved scene has its motion as a formula: the center, the angle and the speed. Before, the scene had the whole shape one time for each 1/60 second. `m.Rotate` now obeys the options `remover` and `suspendMobjectUpdating`.
