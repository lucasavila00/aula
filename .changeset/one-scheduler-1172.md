---
"@beff/aula-cli": patch
---

One rule for the workers (#1172). The commands (`check`, `timeline`, `preview`, `export`) start a worker for each cue that waits, up to the pool size, at once: a one-chapter command no longer waits for a queue of 4 cues for each worker (#1171). It uses more memory (about 340 MB for each narrator worker); the pool size still holds the workers to the free memory. The player's build uses all the workers while the video is paused or not playing yet, and at a seek, a stall or a new voice. While the video plays, it uses only the workers that make each next chapter ready 20 s before it plays, from the measured speed of the voice and the play speed: a far chapter uses 1 worker (#1164).
