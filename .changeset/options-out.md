---
"@beff/aula": patch
"@beff/aula-method": patch
"@beff/aula-cli": patch
---

An option that neither Manim nor aula has is a type error at your line.

**Before:** `m` accepted such an option and ignored it: `vertexConfig: { colour: "#f00" }` of a graph, `width` of a `StealthTip`, `tipShape` of a `LabeledLine`, `includeSign` for the texts of a `Table`, or `runTime` in the options of `ChangeSpeed`. `aula check` passed, and the picture did not change.

**Now:** `aula check` gives a type error for each of them. A key of `vertexConfig` that is not an option and not a vertex of the graph is an error too. `elementToMobjectConfig` takes the options of the entries of that table, or of any entry when you give `elementToMobject`.
