---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The Rust engine owns smooth curves and curve insert.
`setPointsSmoothly` and the TypeScript curve helpers call the engine.
The public Manim call `m.bezier` stays in TypeScript.
