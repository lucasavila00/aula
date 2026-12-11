---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Slides (#1324): a click into a new chapter moves the current dot at once, steps from the target slide instead of the painted one (no more landing two slides ahead from a second click), and shows the player's loading indicator ("Drawing chapter <n>…") while the chapter draws. The chapters before and after a settled slide are asked for ahead of time, and a chapter's scene now goes from the build worker straight to the render worker, so no chapter bytes cross the page's thread.
