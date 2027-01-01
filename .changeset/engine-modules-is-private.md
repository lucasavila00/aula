---
"@beff/aula": patch
---

The declarations of `@beff/aula` do not have the type `EngineModules` any more, and not the two functions that used it. They were internal: no function that a video can call takes or gives them.
