---
"@beff/aula-cli": patch
---

The narrator of each voice and the files of a voice, a Phonon model and the music stems are read through the entry's capabilities (`assets.hosted`, `phonon`, `http`, `narrator`) and kept for the run in `runStorage`. A download prints `Downloading <file>`. A cue that fails no longer stops the other cues of its video; the video still fails.
