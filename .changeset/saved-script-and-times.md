---
"@beff/aula-cli": minor
"@beff/aula": patch
"@beff/aula-method": patch
---

The bundle of a video has its narration script (`<video>/script-<hash>.json`), and the player reads it. It does not make the script again from the chapters, so it downloads the G2P (about 6 MB) only when a voice first speaks in the browser. A prebuilt page never downloads it.

A prebuilt site has a file with the times of each video by each prebuilt voice, in `aula-speech/`. The player has the real length of the video before any audio loads.
