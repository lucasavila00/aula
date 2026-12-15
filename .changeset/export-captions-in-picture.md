---
"@beff/aula-cli": minor
---

`aula export` draws the captions in the picture by default, the same way the player draws them. The engine lays out each caption block once: the blocks end at the end of a sentence ("e.g." does not end one, "…" does), and the lines are measured in the house font. The player, the export, the SRT file and the subtitle track all get the same blocks and lines. In the player, the size setting scales the caption and no longer breaks its lines again. `--captions` picks the output: `picture` (the default), `track` (a clean picture and a soft subtitle track), `srt` (a clean picture and an SRT file next to the MP4, with its name) or `off` (no captions). The `--srt` option is gone: use `--captions srt`.
