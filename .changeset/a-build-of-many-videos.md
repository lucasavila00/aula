---
"@beff/aula-cli": patch
"@beff/aula": patch
---

`aula build` works for a project with many videos.

**Before:** a build of 200 videos stopped with "a chapter ran for 60 s and did not end", although no chapter was slow. The build drew the texts of the slides of all the videos in one step, and the engine kept the memory of each drawing.

**Now:** the build draws the texts of each video in a step of its own, at the same time as the chapters. The engine frees the memory of a scene when the scene ends.
