---
"@beff/aula-cli": minor
"@beff/aula": minor
---

The scene of a chapter has the largest size at which each picture shows, so the player does not search the whole chapter for it at each load and at each larger size. The player loads the clips of the `embed` items with their chapter, not when they start to show. A run of `renderChapter` with `scene: false` gives no scene: `aula check` uses it.
