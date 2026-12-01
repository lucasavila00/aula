---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-narration": minor
"@beff/aula-method": patch
---

No MP4. `aula preview` writes PNG files directly from the Lottie file, at the frames that the engine gives. ffmpeg is not a dependency of aula.

- `aula render` is removed. To watch a video, use `aula web`. To send a video, use `aula bundle` and send the zip or a link to it.
- `aula preview` writes no `<chapter>.mp4` and no `preview.mp4`. For each chapter it writes `moves.md`, `stills/L<line>.png`, `motion/t<s>s.png` and the contact sheets `stills/sheet-NN.png` and `motion/sheet-NN.png` (before: `.jpg`). A still is the Lottie frame of its move: the last frame before the next move starts, or the last frame of the chapter. A motion still is frame `floor(k × 15 / 2)`, one each 0.5 seconds. `<chapter>:<line>` writes the frames from the start of that paragraph to the start of the next one.
- `moveFrames(narration, text)` of `@beff/aula/text` (`move-frames` in the WIT engine), on the narration of one chapter, gives the frame where each paragraph starts and where each of its moves starts: `{ start, moves }[]`.
- `narrateChapter` of `@beff/aula-narration` is removed. Speak each cue at its `speed`, then call `joinChapter(cues, speeches)`.
- Migration: remove ffmpeg from your setup. Replace each `aula render` call with `aula web` or `aula bundle`. Read the contact sheets as `sheet-NN.png`.
