---
"@beff/aula-cli": patch
---

The player tells the page around it that it started, and aula-cloud shows an error when it does not.

**Before:** when a browser refused the frame of a player, the card in a chat and the page of a video had an empty black box.

**Now:** the player sends the message `aula-started` when its HTML runs. When the message does not come in 10 seconds, the box says that the video did not start, and what to do. A player that starts later takes the place of the error.
