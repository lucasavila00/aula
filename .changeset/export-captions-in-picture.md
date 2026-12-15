---
"@beff/aula-cli": minor
"@beff/aula": minor
---

`aula export` draws the captions in the picture by default, the same way the player draws them. The engine lays out each caption block once: the blocks end at the end of a sentence ("e.g." does not end one, "…" does), and the lines are measured in the house font. The player, the transcript, the export, the SRT file and the subtitle track all get the same blocks and lines. In the player, the size setting scales the caption and no longer breaks its lines again. `--captions` picks the output: `picture` (the default), `track` (a clean picture and a soft subtitle track), `srt` (a clean picture and an SRT file next to the MP4, with its name) or `off` (no captions). The `--srt` option is gone: use `--captions srt`.

The engine has one clock and one timeline of the video: the pace of each cue, its waits, the start of each chapter, its clips and its captions. The player, the export, the transcript and the SRT file read the same times, so the picture, the sound and the captions agree at every frame, and a pause of the same length gives the same samples between two cues and between two sentences. `ChapterRun` has the chapter's `timeline` (`DrawnTimeline`) in place of `frames`, `chapterSeconds`, `waits`, `embeds`, `moves` and `narration`; the types `NarrationWait` and `PlayedEmbed` are gone.
