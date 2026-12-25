---
"@beff/aula-cli": patch
---

The Rust module that draws the frames of a prebuilt video now also makes the times of its chapters, cues, clips and captions in seconds, with the function that the engine uses for a drawn video. Before, the TypeScript of the player added the lengths of the chapters and divided by the sample rate. The times are the same. The module is 6 kB larger (3 kB with gzip).
