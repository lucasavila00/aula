---
"@beff/aula": minor
"@beff/aula-cli": patch
---

The engine gives the Lottie frame of each move (`moveFrames` of `@beff/aula/text`, `move-frames` in the WIT engine), on the frame grid that it draws on. `aula preview` takes its stills from it and no longer has its own copy of the narration clock. `aula timeline` and the move-gap check also use the frame grid.
