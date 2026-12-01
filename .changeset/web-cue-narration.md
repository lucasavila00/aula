---
"@beff/aula": minor
"@beff/aula-narration": minor
"@beff/aula-cli": minor
---

`aula web` starts playback after a few seconds of narration, not after a whole chapter. The page narrates one cue at a time, draws the chapter again up to the narrated end, and plays it while the rest is narrated. Where the narration stops, the player waits, like a video that buffers: it continues when 3 seconds are ready.

- `renderChapter` has the option `partial`. With it, the narration meta can have only the first cues of the chapter: the runner stops before the first paragraph that is not narrated, and the chapter holds its picture to the narrated end, with no overrun check and no paragraph checks. Without it, a narration with fewer cues than the text is an error, as before. Only the web app sets it.
- `@beff/aula-narration` has `joinCues(cues, speeches)`: it joins the speech of each cue with its lead-in and pause. `narrateCues` speaks the cues and then calls it.
- The page keeps the speech of each cue in OPFS (`narrated-cues`), keyed by its text, its speed, the voice and the model revision. It removes the old folder of narrated chapters.
