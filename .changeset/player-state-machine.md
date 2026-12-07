---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The player of the web app keeps its state in one place: one state (paused, loading, waiting, held, failed, playing, ended) and one function that changes it. The page shows only what this state gives, so the loading indicator, the play button and the time cannot disagree. Playback, pause, seek and a chapter click work as before.
