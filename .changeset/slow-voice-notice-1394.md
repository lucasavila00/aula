---
"@beff/aula-cli": minor
---

The player tells the viewer when the voice is too slow on this device (#1394): at a hold for the speech of a chapter, after 20 s or more of play with no break, when the workers measured that the voice makes speech slower than playback uses it and that aula-voice would have had the chapter ready, the banner above the picture says "<name> is too slow on this device. aula-voice plays without pauses.", with "Use aula-voice" and "Keep <name>". It shows one time for each voice in a page load, and never for another cause of a hold.
