---
"@beff/aula-cli": patch
---

The player makes the video on demand (#1033). While less than 20 s after the position are ready, the build has one speech in work for each worker of the voice. From 20 s to 60 s, it has one. Then it stops, also while the video is paused. It keeps the chapters from 30 s before the position to 60 s after it, and drops the drawing and the audio of the others. The page asks the narrator only for speeches: the clock of a cue is its speech for every voice, and the build measures no chapter outside the window.
