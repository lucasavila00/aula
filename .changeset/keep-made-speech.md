---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The player no longer throws away speech that it made. Before, when the position moved more than 30 seconds past a chapter, the build dropped the speech of its cues, and a seek back narrated the chapter again. Now the build keeps the speech of each cue that it made until the video or the voice changes. A seek back draws the chapter again from the kept speech at once, and asks the narrator for nothing.
