---
"@beff/aula": minor
"@beff/aula-cli": minor
---

A picture file that does not decode is now an error in the player, the article stills and the slides (#1326), instead of a frame, PNG or slide with the picture silently missing: the render task fails with the decode message (for example `picture 0: PNG: …`), and the page shows it on the error screen.
