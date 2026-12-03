---
"@beff/aula-cli": patch
---

The web app has no buffering now. The narrator is much faster than playback, so the page adds each chapter to the video one time, when all its cues are narrated. Playback starts, and starts again after a seek, when 1 second is ready after the position. After that it does not wait. The spinner and the `waiting` playback state are removed. If the narration is late (this is not expected), playback stops at the end of the chapters that are ready, and starts again when the next chapter is ready.
