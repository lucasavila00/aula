---
"@beff/aula-cli": patch
---

aula-cloud writes a script in each page of a player that says that the page runs, and shows an error when this message does not come.

**Before:** when a browser refused the frame of a player, the card in a chat and the page of a video had an empty box.

**Now:** the page of the player that aula-cloud sends says `aula-started` when it runs. When the message does not come in 10 seconds, the box says that the video did not start, and what to do. A player that starts later takes the place of the error.
