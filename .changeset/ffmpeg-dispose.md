---
"@beff/aula-cli": patch
---

When the frames for ffmpeg fail (for example, a renderer error), ffmpeg stops too (`using`). Before, it waited on its open input in the worker (#963). The download of a voice file removes its temporary folder, and a run clears its project fonts, with `using` (#941).
