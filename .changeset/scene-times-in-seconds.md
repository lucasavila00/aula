---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Each time in the file of a scene is in seconds: the length, the start and the stop of each shape, the start of each part of a shape, the keys of the ambient motion and the start of each clock. Before, these times were counts of 1/60 second. The file no longer has a frame rate.

When a round of `m.Loop` ends exactly at the time of a picture, the picture shows the start of the next round. Before, a rounding error decided between the end and the start.
