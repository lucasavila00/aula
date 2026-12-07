---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The web player writes its page only when something that shows changes (#837). Before, on each animation frame it wrote the seek bar, its background, the time and the caption again, also when they did not change. Firefox then did the layout and the paint of the page again on each frame, and used about 60% of one CPU core while a video played. Now the time and the caption change only when their text changes, and the seek bar moves with a transform, which needs no layout. The seek bar looks the same. Its value for a screen reader changes once a second while the video plays, and at once on a seek or a pause.
