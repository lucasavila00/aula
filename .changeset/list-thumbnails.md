---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

**Before:** each page with a list of videos drew the thumbnails in the browser. The page had to load the engine first.

**Now:** `aula build` saves the thumbnail of each video as a PNG file, and the lists show this file. The browser loads only the pictures near the view.
