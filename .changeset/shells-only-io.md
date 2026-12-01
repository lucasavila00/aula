---
"@beff/aula-cli": patch
---

The rest of the logic of the shells moves to the core. The video build of the web app, its state types and the stack frames of bundled code move to `@beff/aula-project`; the speech cache of cues moves to `@beff/aula-narration`. `aula preview` gets the picture folders (the motion stills each half second and the sheet sizes) from `@beff/aula-project`, and its render process only draws them. Nothing that a user sees changes.
