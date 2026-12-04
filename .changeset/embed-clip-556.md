---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

New row ``embed`note`("clips/demo.mp4")``: a prepared clip (MP4 or WebM video, WAV or MP3 sound with an optional PNG or JPEG picture) plays between two `say` rows while the narration is silent. `check` reads the file header and reports a bad file at the `embed` line; `script` and `timeline` print each clip with its length; `preview` shows the picture of the clip; `export` lays the video and the sound into the MP4 file with `ffmpeg`; `aula web` and the site play the clip on the audio clock.
