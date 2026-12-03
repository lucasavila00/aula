---
"@beff/aula-cli": patch
---

In the web app, a seek or an edit starts the build at the cue where the player is. Before, the build read the video second on its own timeline, which differs from the page's for a short time after a chapter is drawn, so it could start at another cue and play the sound late.
